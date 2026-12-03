import type Database from 'better-sqlite3'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isAutomatedEmail, MAX_MEETING } from '../google'
import { normalizeName } from '../shared/normalize'
import { checkMacFile, macTime, optional, requireColumns, schemaOf, withDbCopy } from '../shared/mac'
import type { ImportOptions, Store } from '../shared/store'

// Agenda do Mac: as reuniões de todas as contas do app Calendário (Google, Exchange/Outlook, iCloud), direto do
// banco dele, com Acesso Total ao Disco. Funciona como a Agenda do Google Takeout: cada convidado vira contato
// (pelo email) e cada reunião, uma interação com cada um (ext_id "cal:", que a proximidade conta como encontro).
// Reunião recorrente conta uma vez (a série), mais as ocorrências que foram editadas, como no Takeout.

const CANDIDATES = [
  path.join(os.homedir(), 'Library/Group Containers/group.com.apple.calendar/Calendar.sqlitedb'),
  path.join(os.homedir(), 'Library/Calendars/Calendar.sqlitedb'),
]

/** Códigos do Calendário: participante convidado/organizador, e a resposta do convite. */
const ATTENDEE = 7, ORGANIZER = 8
const ACCEPTED = 1, DECLINED = 2
const CANCELLED = 3 // status do evento
const ROOM_OR_RESOURCE = new Set([2, 3]) // tipo do participante: sala, recurso

export function importMacCalendar(store: Store, p: string, _opts: ImportOptions = {}) {
  const file = p || CANDIDATES.find((f) => fs.existsSync(f)) || CANDIDATES[0]
  checkMacFile(file, 'a agenda do Mac',
    'Não achei a agenda do Mac. Abra o app Calendário e adicione suas contas (Google, Outlook, iCloud) em Calendário › Ajustes › Contas.')
  withDbCopy(file, (db) => readCalendar(store, db))
}

type Row = {
  id: number; uid: string | null; start_date: number; summary: string | null; status: number | null; organizer_id: number | null; self_attendee_id: number | null
  pid: number; entity_type: number | null; pstatus: number | null; ptype: number | null; is_self: number | null; email: string | null; address: string | null
  display_name: string | null; first_name: string | null; last_name: string | null; self_email: string | null
}

function readCalendar(store: Store, src: Database.Database) {
  const t = schemaOf(src)
  requireColumns(t, { CalendarItem: ['ROWID', 'start_date'], Participant: ['ROWID', 'owner_id'] }, 'Calendário')
  const ci = (c: string) => optional(t, 'CalendarItem', c)
  const pa = (c: string, alias = c) => optional(t, 'Participant', c, alias)
  const id = (c: string) => optional(t, 'Identity', c)
  const hasIdentity = t.has('Identity')
  const hasStore = t.has('Calendar') && t.has('Store') && t.get('Calendar')!.has('store_id')
  const where = [
    t.get('CalendarItem')!.has('entity_type') ? `CalendarItem.entity_type = 2` : '1',
    t.get('CalendarItem')!.has('hidden') ? `IFNULL(CalendarItem.hidden, 0) = 0` : '1',
    hasStore && t.get('Store')!.has('disabled') ? `IFNULL(Store.disabled, 0) = 0` : '1',
  ].join(' AND ')
  const rows = src.prepare(`
    SELECT CalendarItem.ROWID AS id, ${ci('unique_identifier')}, CalendarItem.start_date, ${ci('summary')}, ${ci('status')}, ${ci('organizer_id')}, ${ci('self_attendee_id')},
      Participant.ROWID AS pid, ${pa('entity_type')}, ${pa('status', 'pstatus')}, ${pa('type', 'ptype')}, ${pa('is_self')}, ${pa('email')},
      ${hasIdentity ? `${id('address')}, ${id('display_name')}, ${id('first_name')}, ${id('last_name')}` : 'NULL AS address, NULL AS display_name, NULL AS first_name, NULL AS last_name'},
      ${hasStore && t.get('Calendar')!.has('self_identity_email') ? 'Calendar.self_identity_email' : 'NULL'} AS self_email
    FROM CalendarItem JOIN Participant ON Participant.owner_id = CalendarItem.ROWID
    ${hasIdentity ? 'LEFT JOIN Identity ON Identity.rowid = Participant.identity_id' : ''}
    ${hasStore ? 'LEFT JOIN Calendar ON Calendar.ROWID = CalendarItem.calendar_id LEFT JOIN Store ON Store.ROWID = Calendar.store_id' : ''}
    WHERE ${where} ORDER BY CalendarItem.ROWID`).all() as (Row & { unique_identifier?: string | null })[]

  // agrupa os participantes por evento
  const events = new Map<number, Row[]>()
  for (const r of rows) events.set(r.id, [...(events.get(r.id) ?? []), r])

  // seus emails: quem o Calendário marca como "eu", mais o email da conta de cada agenda
  const me = new Set<string>()
  for (const r of rows) {
    if (r.self_email) me.add(r.self_email.toLowerCase())
    if (r.is_self === 1 || r.pid === r.self_attendee_id) { const e = emailOf(r); if (e) me.add(e) }
  }
  store.stats.me_emails = me.size

  for (const [eventId, parts] of events) {
    const ev = parts[0]
    if (ev.status === CANCELLED) { store.inc('meetings_cancelled'); continue }
    const ts = macTime(ev.start_date)
    if (!ts) continue
    const people = new Map<string, { name: string | null; organizer: boolean }>()
    let mine: Row | null = null, iOrganize = false
    for (const p of parts) {
      const email = emailOf(p)
      const organizer = p.entity_type === ORGANIZER || p.pid === ev.organizer_id
      const self = p.is_self === 1 || p.pid === ev.self_attendee_id || (!!email && me.has(email))
      if (self) { if (organizer) iOrganize = true; else mine = p; continue }
      if (!email || ROOM_OR_RESOURCE.has(p.ptype ?? -1) || isAutomatedEmail(email)) continue
      if (p.entity_type != null && p.entity_type !== ATTENDEE && p.entity_type !== ORGANIZER) continue
      const name = normalizeName(p.display_name) ?? normalizeName([p.first_name, p.last_name].filter(Boolean).join(' '))
      if (!people.has(email)) people.set(email, { name: name && !name.includes('@') ? name : null, organizer })
    }
    if (!people.size) continue
    if (people.size + 1 > MAX_MEETING) { store.inc('meetings_too_big'); continue }
    if (mine?.pstatus === DECLINED) { store.inc('meetings_declined'); continue }
    // organizou ou aceitou = você foi; convite em aberto conta como recebido
    const direction = iOrganize || mine?.pstatus === ACCEPTED || (!mine && !iOrganize) ? 'out' : 'in'
    const key = `${(ev as { unique_identifier?: string | null }).unique_identifier ?? `row${eventId}`}:${ev.start_date}`
    for (const [email, who] of people) {
      const cid = store.upsertContact({ source_id: email, display_name: who.name ?? email.split('@')[0], emails: [email], extra: { origin: 'calendar' } }, !who.name)
      store.addInteraction({ contact_id: cid, thread_id: null, ext_id: `cal:${key}:${email}`, timestamp: ts, direction })
    }
    store.inc('meetings')
  }
}

function emailOf(r: Row): string | null {
  const raw = (r.email || (r.address?.toLowerCase().startsWith('mailto:') ? r.address.slice(7) : '') || '').trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) ? raw : null
}
