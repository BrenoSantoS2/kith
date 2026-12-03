import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { isDir, walk } from '../shared/fs'
import { normalizeName, toIso } from '../shared/normalize'
import type { ImportOptions, Store } from '../shared/store'
import { importCard } from '../vcard'
import { parseVcards } from '../vcard/parse'
import { parseIcs } from './ics'
import { decodeHeader, forEachMessage, parseAddresses, type MailHeaders } from './mbox'

// Google Takeout: Contatos (.vcf), Agenda (.ics) e Gmail (.mbox).
// - Contatos: agenda do Google, como o vCard.
// - Agenda: cada reunião vira uma interação com cada participante (sinal mais forte de proximidade).
// - Gmail: SÓ cabeçalhos (de, para, data, thread). Assunto e corpo não são lidos.
// A mesma pessoa (mesmo email) é um contato só, venha de onde vier.

/** Reunião com mais gente que isso é all-hands/evento, não relação. */
export const MAX_MEETING = 15
/** Email pra mais gente que isso é disparo, não conversa. */
export const MAX_RECIPIENTS = 10

/** Contas de função (não são pessoa): automáticas e institucionais. */
const BULK_FROM = /(^|[._+-])(no-?reply|do-?not-?reply|notifications?|notificacoes|mailer-daemon|postmaster|newsletter|news|marketing|bounce|alerts?|digest|updates|info|contato|contact|suporte|support|billing|faturamento|hello|hi|ola|oi|team|equipe|time|comunicacao|comunicacoes|relacionamento|atendimento|onboarding|welcome|boasvindas|sac|ouvidoria|help|ajuda|faq|invoice|invoices|nfe|nota-?fiscal|jobs|careers|vagas|recrutamento|talentos|events|eventos|workspace|admin|security|seguranca|privacy|privacidade|feedback|community|comunidade|partners|parcerias|sales|vendas|orders|pedidos|receipts|recibos|account|accounts|conta|cadastro|calendar-?invite|calendar-?notifications?|invites?|convites?)([._+-]|@)/i
const SKIP_DOMAINS = /(^|\.)(resource\.calendar\.google\.com|group\.calendar\.google\.com|calendar\.google\.com|googlegroups\.com)$/i
/** Plataformas de disparo: o remetente nunca é uma pessoa. */
const BULK_DOMAINS = /(^|\.)(customer\.io|sendgrid\.net|mailchimp\.com|mcsv\.net|mailgun\.org|amazonses\.com|sparkpostmail\.com|hubspotemail\.net|intercom-mail\.com|mandrillapp\.com|postmarkapp\.com|substack\.com|beehiiv\.com|rdstation\.com\.br)$|unsubscribe|bounce/i

/** Endereço que não é pessoa: sala/recurso da agenda, plataforma de disparo ou conta de função (no-reply, suporte…). */
export function isAutomatedEmail(email: string) {
  const domain = email.split('@')[1] ?? ''
  return SKIP_DOMAINS.test(domain) || BULK_DOMAINS.test(domain) || BULK_FROM.test(email)
}

function isBulk(h: MailHeaders): boolean {
  if (h['list-unsubscribe'] || h['list-id']) return true
  if (/^(bulk|list|junk)$/i.test(h.precedence ?? '')) return true
  if (h['auto-submitted'] && !/^no$/i.test(h['auto-submitted'])) return true
  return false
}

const labelsOf = (h: MailHeaders) => decodeHeader(h['x-gmail-labels'] ?? '').toLowerCase()
const isSent = (h: MailHeaders) => /(^|,)\s*(sent|enviad[oa]s?|sent mail)\s*(,|$)/.test(labelsOf(h))
const isJunk = (h: MailHeaders) => /(^|,)\s*(spam|trash|lixeira|lixo)\s*(,|$)/.test(labelsOf(h))

export function importGoogle(store: Store, root: string, opts: ImportOptions = {}) {
  if (!isDir(root)) throw new Error(`esperava a pasta extraída do Google Takeout: ${root}`)
  const files = walk(root)
  const vcfs = files.filter((f) => /\.vcf$/i.test(f))
  const icss = files.filter((f) => /\.ics$/i.test(f))
  const mboxes = files.filter((f) => /\.mbox$/i.test(f))
  if (!vcfs.length && !icss.length && !mboxes.length) throw new Error(`nenhum .vcf, .ics ou .mbox em ${root}`)

  // ── quem é você ─────────────────────────────────────────────────────────
  const me = new Set((opts.me ?? '').split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter((s) => s.includes('@')))
  const calendars = icss.map((f) => ({ file: f, cal: parseIcs(fs.readFileSync(f, 'utf8')) }))
  for (const { cal, file } of calendars) {
    // a agenda principal se chama pelo seu email
    // (o "ana@x.co.appointment_schedule.ics" não é um segundo email: domínio só com letras, números, ponto e hífen)
    for (const c of [cal.name, path.basename(file, '.ics')]) if (c && /^[^\s@]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(c)) me.add(c.toLowerCase())
  }
  if (mboxes.length && !opts.me) {
    const sentFrom = new Map<string, number>()
    for (const f of mboxes) forEachMessage(f, (h) => {
      if (!isSent(h)) return
      const from = parseAddresses(h.from)[0]
      if (from) sentFrom.set(from.email, (sentFrom.get(from.email) ?? 0) + 1)
    })
    const top = [...sentFrom.entries()].sort((a, b) => b[1] - a[1])[0]
    if (top) me.add(top[0])
  }
  store.stats.me_emails = me.size
  if (!me.size && (icss.length || mboxes.length)) store.error('não deu pra saber seu email: passe --me voce@dominio.com (direção das interações fica como recebida)')

  // ── limpeza: o filtro de remetente automático melhora com o tempo; o que um import antigo deixou
  //    passar e hoje seria descartado sai (só contatos vindos de Gmail/Agenda, nunca da sua agenda)
  const stale = (store.db.prepare(`SELECT id, source_id FROM contact WHERE source = 'google' AND json_extract(extra_json, '$.origin') IN ('gmail', 'calendar')`).all() as { id: number; source_id: string }[])
    .filter((c) => isAutomatedEmail(c.source_id))
  for (const c of stale) store.db.prepare(`DELETE FROM contact WHERE id = ?`).run(c.id)
  if (stale.length) store.stats.removed_automated = stale.length

  // ── contatos ────────────────────────────────────────────────────────────
  const byEmail = new Map<string, number>()
  for (const f of vcfs) {
    parseVcards(fs.readFileSync(f, 'utf8')).forEach((card, i) => {
      try {
        const { id, emails } = importCard(store, card, { origin: 'contacts' })
        for (const e of emails) {
          const email = e.trim().toLowerCase()
          if (email && !me.has(email)) byEmail.set(email, id)
        }
        store.inc('contacts_cards')
      } catch (e) {
        store.error(`contato ${i + 1}: ${(e as Error).message}`, { file: f })
      }
    })
  }

  /** Contato de um email; reaproveita o da agenda do Google se já existir. */
  const personFor = (email: string, name: string | null, origin: 'calendar' | 'gmail'): number | null => {
    const domain = email.split('@')[1] ?? ''
    if (me.has(email) || SKIP_DOMAINS.test(domain) || BULK_DOMAINS.test(domain) || BULK_FROM.test(email)) return null
    const known = byEmail.get(email)
    if (known) return known
    const id = store.upsertContact({
      source_id: email, display_name: normalizeName(name) ?? email.split('@')[0], emails: [email], extra: { origin },
    }, true)
    byEmail.set(email, id)
    return id
  }

  // ── agenda ──────────────────────────────────────────────────────────────
  for (const { cal } of calendars) {
    for (const ev of cal.events) {
      if (ev.status === 'CANCELLED' || !ev.start) continue
      const people = new Map<string, string | null>()
      if (ev.organizer) people.set(ev.organizer.email, ev.organizer.name)
      for (const a of ev.attendees) if (!people.has(a.email)) people.set(a.email, a.name)
      const others = [...people.keys()].filter((e) => !me.has(e) && !SKIP_DOMAINS.test(e.split('@')[1] ?? ''))
      if (!others.length) continue
      if (people.size > MAX_MEETING) { store.inc('meetings_too_big'); continue }
      const mine = ev.attendees.find((a) => me.has(a.email))
      const iOrganize = !!ev.organizer && me.has(ev.organizer.email)
      if (!iOrganize && !mine) { store.inc('meetings_not_mine'); continue } // agenda compartilhada de outra pessoa
      if (mine?.partstat === 'DECLINED') { store.inc('meetings_declined'); continue }
      // organizou ou aceitou = você foi; convite em aberto conta como recebido
      const direction = iOrganize || mine?.partstat === 'ACCEPTED' ? 'out' : 'in'
      const evKey = `${ev.uid ?? crypto.createHash('sha1').update(ev.start + others.join()).digest('hex')}:${ev.recurrenceId ?? ''}`
      for (const email of others) {
        const id = personFor(email, people.get(email) ?? null, 'calendar')
        if (id) store.addInteraction({ contact_id: id, thread_id: null, ext_id: `cal:${evKey}:${email}`, timestamp: ev.start, direction })
      }
      store.inc('meetings')
    }
  }

  // ── gmail (cabeçalhos) ──────────────────────────────────────────────────
  for (const f of mboxes) {
    forEachMessage(f, (h) => {
      if (isJunk(h)) return
      if (isBulk(h)) { store.inc('emails_bulk'); return }
      const from = parseAddresses(decodeHeader(h.from ?? ''))[0]
      if (!from) return
      if (BULK_FROM.test(from.email) || BULK_DOMAINS.test(from.email.split('@')[1] ?? '')) { store.inc('emails_bulk'); return }
      const recipients = [...parseAddresses(decodeHeader(h.to ?? '')), ...parseAddresses(decodeHeader(h.cc ?? ''))]
      if (recipients.length > MAX_RECIPIENTS) { store.inc('emails_mass'); return }
      const date = toIso(h.date ?? null)
      if (!date) { store.inc('emails_no_date'); return }
      const out = me.has(from.email)
      const targets = out ? recipients.filter((r) => !me.has(r.email)) : [from]
      if (!targets.length) return
      const msgId = (h['message-id'] ?? '').replace(/[<>\s]/g, '') || crypto.createHash('sha1').update(`${h.from}|${h.date}|${h.to}`).digest('hex')
      const thrid = h['x-gm-thrid']
      const participants = new Set([from.email, ...recipients.map((r) => r.email)].filter((e) => !me.has(e)))
      const threadId = thrid ? store.upsertThread({ source_thread_id: `mail:${thrid}`, title: null, is_group: participants.size > 1 }) : null
      for (const t of targets) {
        const id = personFor(t.email, t.name, 'gmail')
        if (!id) continue
        if (threadId) store.addMember(threadId, id)
        store.addInteraction({ contact_id: id, thread_id: threadId, ext_id: `mail:${msgId}:${t.email}`, timestamp: date, direction: out ? 'out' : 'in' })
      }
      store.inc(out ? 'emails_sent' : 'emails_received')
    })
  }
}
