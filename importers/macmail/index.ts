import type Database from 'better-sqlite3'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isAutomatedEmail, MAX_RECIPIENTS } from '../google'
import { normalizeName } from '../shared/normalize'
import { checkMacFile, coded, NEEDS_DISK_ACCESS, optional, requireColumns, schemaOf, withDbCopy } from '../shared/mac'
import type { ImportOptions, Store } from '../shared/store'

// Mail do Mac: quem mandou email pra quem e quando, de todas as contas do app Mail (Gmail, Outlook, iCloud…), pelo
// índice que o próprio Mail mantém (~/Library/Mail/V*/MailData/Envelope Index), com Acesso Total ao Disco.
// Como o Gmail do Takeout: só cabeçalhos, nunca o texto. Newsletters e remetentes automáticos ficam de fora.

const MAIL_DIR = path.join(os.homedir(), 'Library/Mail')

/** Pastas de enviados (Gmail, iCloud, Exchange, e os nomes em português). */
const SENT = /(^|\/)(\[gmail\]\/)?(sent( messages| mail| items)?|enviad[oa]s?|itens enviados|e-?mails enviados|mensagens enviadas)$/i
const JUNK = /(^|\/)(\[gmail\]\/)?(spam|junk( e-?mail)?|lixo eletr[oô]nico|trash|lixeira|deleted( items| messages)?|itens exclu[ií]dos)$/i

/** O índice mais novo do Mail (V10 no macOS atual; V9/V8 nos antigos). */
function findIndex(): string {
  let versions: string[]
  try {
    versions = fs.readdirSync(MAIL_DIR).filter((d) => /^V\d+$/.test(d)).sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)))
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code === 'EPERM' || code === 'EACCES') throw coded(NEEDS_DISK_ACCESS, 'O Mac não deixou o Kith ler o índice do Mail. Falta dar Acesso Total ao Disco pro Kith.')
    throw coded('source_missing', 'Não achei o app Mail configurado neste Mac. Adicione suas contas em Mail › Ajustes › Contas e espere ele baixar os emails.')
  }
  for (const v of versions) {
    const f = path.join(MAIL_DIR, v, 'MailData', 'Envelope Index')
    if (fs.existsSync(f)) return f
  }
  throw coded('source_missing', 'Não achei o índice do Mail. Abra o app Mail, adicione suas contas e espere ele baixar os emails.')
}

export function importMacMail(store: Store, p: string, opts: ImportOptions = {}) {
  const file = p || findIndex()
  checkMacFile(file, 'o índice do Mail', 'Não achei o índice do Mail neste Mac.')
  withDbCopy(file, (db) => readMail(store, db, opts))
}

const mailboxPath = (url: string | null) => {
  try { return decodeURIComponent((url ?? '').replace(/^[a-z]+:\/\/[^/]*\//i, '')) } catch { return url ?? '' }
}

function readMail(store: Store, src: Database.Database, opts: ImportOptions) {
  const t = schemaOf(src)
  requireColumns(t, { messages: ['ROWID', 'sender', 'mailbox'], addresses: ['ROWID', 'address'], mailboxes: ['ROWID', 'url'], recipients: ['type'] }, 'Mail')
  const rc = t.get('recipients')!
  const rMsg = rc.has('message') ? 'message' : 'message_id', rAddr = rc.has('address') ? 'address' : 'address_id'

  const addresses = new Map<number, { email: string; name: string | null }>()
  for (const a of src.prepare(`SELECT ROWID, address, ${optional(t, 'addresses', 'comment')} FROM addresses`).all() as { ROWID: number; address: string; comment: string | null }[]) {
    const email = a.address?.trim().toLowerCase()
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) addresses.set(a.ROWID, { email, name: normalizeName(a.comment) })
  }
  const mailboxes = new Map<number, string>()
  for (const m of src.prepare(`SELECT ROWID, url FROM mailboxes`).all() as { ROWID: number; url: string | null }[]) mailboxes.set(m.ROWID, mailboxPath(m.url))

  // pastas de cada mensagem: a própria e, no Gmail, as etiquetas (tudo fica em "Todos os e-mails")
  const labelsOf = new Map<number, number[]>()
  if (t.get('labels')?.has('message_id') && t.get('labels')?.has('mailbox_id')) {
    for (const l of src.prepare(`SELECT message_id, mailbox_id FROM labels`).all() as { message_id: number; mailbox_id: number }[]) labelsOf.set(l.message_id, [...(labelsOf.get(l.message_id) ?? []), l.mailbox_id])
  }
  const folders = (id: number, mailbox: number) => [mailbox, ...(labelsOf.get(id) ?? [])].map((m) => mailboxes.get(m) ?? '')

  const recipientsOf = new Map<number, { addr: number; type: number }[]>()
  for (const r of src.prepare(`SELECT ${rMsg} AS message, ${rAddr} AS address, type FROM recipients`).all() as { message: number; address: number; type: number }[]) {
    recipientsOf.set(r.message, [...(recipientsOf.get(r.message) ?? []), { addr: r.address, type: r.type }])
  }

  const m = (c: string) => optional(t, 'messages', c)
  const msgs = src.prepare(`SELECT messages.ROWID AS id, messages.sender, messages.mailbox, ${m('global_message_id')}, ${m('date_sent')}, ${m('date_received')}, ${m('deleted')}, ${m('unsubscribe_type')}, ${m('list_id_hash')} FROM messages`).all() as
    { id: number; sender: number; mailbox: number; global_message_id: number | null; date_sent: number | null; date_received: number | null; deleted: number | null; unsubscribe_type: number | null; list_id_hash: number | null }[]

  // seus endereços: quem manda o que está nas pastas de enviados (mais o --me, se veio)
  const me = new Set((opts.me ?? '').split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter((s) => s.includes('@')))
  const sentBy = new Map<string, number>()
  for (const x of msgs) {
    if (!folders(x.id, x.mailbox).some((f) => SENT.test(f))) continue
    const s = addresses.get(x.sender)?.email
    if (s) sentBy.set(s, (sentBy.get(s) ?? 0) + 1)
  }
  for (const [email, n] of sentBy) if (n >= 3) me.add(email)
  store.stats.me_emails = me.size
  if (!me.size) store.error('não deu pra saber seu email (nenhuma pasta de enviados): os emails entram como recebidos')

  const contacts = new Map<string, number>()
  const contactFor = (email: string, name: string | null) => {
    const known = contacts.get(email)
    if (known) return known
    const id = store.upsertContact({ source_id: email, display_name: name ?? email.split('@')[0], emails: [email], extra: { origin: 'mail' } }, !name)
    contacts.set(email, id)
    return id
  }
  const seen = new Set<string>()
  for (const x of msgs) {
    if (x.deleted) continue
    // a mesma mensagem em várias pastas (Gmail) tem o mesmo global_message_id: conta uma vez
    const key = String(x.global_message_id ?? `r${x.id}`)
    if (seen.has(key)) continue
    seen.add(key)
    if (folders(x.id, x.mailbox).some((f) => JUNK.test(f))) { store.inc('emails_junk'); continue }
    const sender = addresses.get(x.sender)
    if (!sender) continue
    const secs = x.date_sent || x.date_received
    if (!secs) { store.inc('emails_no_date'); continue }
    const ts = new Date(secs * 1000).toISOString()
    const out = me.has(sender.email)
    // newsletter (tem link de descadastro ou lista) e remetente automático: não é relação
    if (!out && (x.unsubscribe_type || x.list_id_hash || isAutomatedEmail(sender.email))) { store.inc('emails_bulk'); continue }
    const rcpts = (recipientsOf.get(x.id) ?? []).map((r) => addresses.get(r.addr)).filter((a): a is { email: string; name: string | null } => !!a)
    if (rcpts.length > MAX_RECIPIENTS) { store.inc('emails_mass'); continue }
    const targets = out ? rcpts.filter((r) => !me.has(r.email) && !isAutomatedEmail(r.email)) : [sender]
    for (const r of new Map(targets.map((x) => [x.email, x])).values()) {
      store.addInteraction({ contact_id: contactFor(r.email, r.name), thread_id: null, ext_id: `mail:${key}:${r.email}`, timestamp: ts, direction: out ? 'out' : 'in' })
    }
    if (targets.length) store.inc(out ? 'emails_sent' : 'emails_received')
  }
}
