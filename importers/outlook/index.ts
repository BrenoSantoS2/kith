import fs from 'node:fs'
import { isAutomatedEmail, MAX_MEETING, MAX_RECIPIENTS } from '../google'
import type { ImportOptions, Store } from '../shared/store'

// Outlook / Microsoft 365: o app busca pelo Microsoft Graph (lib/outlook/sync.ts) e salva um retrato; aqui ele vira
// contatos (pelo email) e interações, como o Google Takeout: reunião ("cal:", conta como encontro) e email ("mail:",
// só cabeçalho). Recusadas, canceladas, salas, reuniões grandes, disparos e a caixa "Outros" ficam de fora.

type Party = { email: string; name: string | null }
export type OutlookSnapshot = {
  me: string | null
  events: { id: string; at: string; cancelled: boolean; organizer: Party | null; isOrganizer: boolean; response: string | null; attendees: (Party & { resource: boolean })[] }[]
  mails: { id: string; at: string; out: boolean; from: Party | null; to: Party[]; other: boolean }[]
}

export function importOutlook(store: Store, file: string, opts: ImportOptions = {}) {
  if (!fs.existsSync(file)) throw new Error(`arquivo não encontrado: ${file}`)
  const snap = JSON.parse(fs.readFileSync(file, 'utf8')) as OutlookSnapshot
  const me = new Set([snap.me ?? '', ...(opts.me ?? '').split(/[,\s]+/)].map((s) => s.trim().toLowerCase()).filter((s) => s.includes('@')))
  const contacts = new Map<string, number>()
  const contactFor = (p: Party, origin: string) => {
    const known = contacts.get(p.email)
    if (known && !p.name) return known
    const id = store.upsertContact({ source_id: p.email, display_name: p.name ?? p.email.split('@')[0], emails: [p.email], extra: { origin } }, !p.name)
    contacts.set(p.email, id)
    return id
  }
  const isPerson = (p: Party) => !me.has(p.email) && !isAutomatedEmail(p.email)

  for (const ev of snap.events ?? []) {
    if (ev.cancelled) { store.inc('meetings_cancelled'); continue }
    if (ev.response === 'declined') { store.inc('meetings_declined'); continue }
    const people = new Map<string, Party>()
    for (const p of [ev.organizer, ...ev.attendees.filter((a) => !a.resource)]) if (p && isPerson(p) && !people.has(p.email)) people.set(p.email, p)
    if (!people.size) continue
    if (people.size + 1 > MAX_MEETING) { store.inc('meetings_too_big'); continue }
    // organizou ou aceitou = você foi; convite em aberto conta como recebido
    const direction = ev.isOrganizer || ['accepted', 'tentativelyAccepted', 'organizer'].includes(ev.response ?? '') ? 'out' : 'in'
    for (const p of people.values()) store.addInteraction({ contact_id: contactFor(p, 'outlook_calendar'), thread_id: null, ext_id: `cal:${ev.id}:${ev.at}:${p.email}`, timestamp: ev.at, direction })
    store.inc('meetings')
  }

  for (const m of snap.mails ?? []) {
    if (m.out) {
      const to = [...new Map(m.to.filter(isPerson).map((p) => [p.email, p])).values()]
      if (m.to.length > MAX_RECIPIENTS) { store.inc('emails_mass'); continue }
      if (!to.length) continue
      for (const p of to) store.addInteraction({ contact_id: contactFor(p, 'outlook_mail'), thread_id: null, ext_id: `mail:${m.id}:${p.email}`, timestamp: m.at, direction: 'out' })
      store.inc('emails_sent')
    } else {
      // "Outros" (a caixa que o Outlook separa pra newsletters e avisos) e remetente automático não são relação
      if (m.other || !m.from || !isPerson(m.from)) { store.inc('emails_bulk'); continue }
      if (m.to.length > MAX_RECIPIENTS) { store.inc('emails_mass'); continue }
      store.addInteraction({ contact_id: contactFor(m.from, 'outlook_mail'), thread_id: null, ext_id: `mail:${m.id}:${m.from.email}`, timestamp: m.at, direction: 'in' })
      store.inc('emails_received')
    }
  }
}
