import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DB } from '../../db'
import { runImport } from '../../importers'
import type { OutlookSnapshot } from '../../importers/outlook'
import type { ImportResult } from '../../importers/shared/store'
import { getSetting, setSetting } from '../settings'
import { graph, OutlookError, outlookStatus } from './client'

// Sincroniza o Outlook: reuniões (a visão de calendário já abre as recorrentes em ocorrências) e cabeçalhos de email
// (Enviados e Caixa de Entrada), desde a última vez; na primeira, os últimos 3 anos. Importa como as outras fontes.

const AUTO_EVERY = 6 * 60 * 60 * 1000
const FIRST_YEARS = 3
const MAX_PAGES = 300

type Addr = { emailAddress?: { name?: string | null; address?: string | null } | null }
type GEvent = {
  id: string; iCalUId?: string | null; start?: { dateTime?: string } | null; isCancelled?: boolean; isOrganizer?: boolean
  responseStatus?: { response?: string } | null; organizer?: Addr | null; attendees?: (Addr & { type?: string })[] | null
}
type GMessage = { id: string; internetMessageId?: string | null; sentDateTime?: string | null; receivedDateTime?: string | null; from?: Addr | null; toRecipients?: Addr[] | null; ccRecipients?: Addr[] | null; inferenceClassification?: string | null }
type Page<T> = { value?: T[]; '@odata.nextLink'?: string }

const party = (a: Addr | null | undefined) => {
  const email = a?.emailAddress?.address?.trim().toLowerCase()
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? { email, name: a?.emailAddress?.name?.trim() || null } : null
}
// o Graph devolve "2026-11-10T14:00:00.0000000" em UTC (pedimos outlook.timezone="UTC"), sem o Z
const utc = (s: string | null | undefined) => { if (!s) return null; const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`); return Number.isNaN(t) ? null : new Date(t).toISOString() }

async function all<T>(db: DB, first: string): Promise<T[]> {
  const out: T[] = []
  let next: string | undefined = first
  for (let i = 0; next && i < MAX_PAGES; i++) {
    const page = (await graph(db, next)) as Page<T>
    out.push(...(page.value ?? []))
    next = page['@odata.nextLink']
  }
  return out
}

let running: Promise<ImportResult> | null = null
let lastAuto = 0

export function syncOutlook(db: DB): Promise<ImportResult> {
  running ??= run(db).finally(() => { running = null })
  return running
}

async function run(db: DB): Promise<ImportResult> {
  const status = outlookStatus(db)
  if (!status.connected) throw new OutlookError('o Outlook não está conectado', 'not_connected')
  const startedAt = new Date().toISOString()
  const last = getSetting(db, 'outlook_synced_at')
  const since = last ? new Date(Date.parse(last) - 7 * 24 * 36e5).toISOString() : new Date(Date.now() - FIRST_YEARS * 365 * 24 * 36e5).toISOString()
  let snap: OutlookSnapshot
  try {
    const sel = 'id,iCalUId,start,isCancelled,isOrganizer,responseStatus,organizer,attendees'
    const events = await all<GEvent>(db, `/me/calendarView?startDateTime=${encodeURIComponent(since)}&endDateTime=${encodeURIComponent(startedAt)}&$select=${sel}&$top=200`)
    const sent = await all<GMessage>(db, `/me/mailFolders/sentitems/messages?$select=id,internetMessageId,sentDateTime,toRecipients,ccRecipients&$filter=${encodeURIComponent(`sentDateTime ge ${since}`)}&$top=200`)
    const inbox = await all<GMessage>(db, `/me/mailFolders/inbox/messages?$select=id,internetMessageId,receivedDateTime,from,toRecipients,ccRecipients,inferenceClassification&$filter=${encodeURIComponent(`receivedDateTime ge ${since}`)}&$top=200`)
    snap = {
      me: status.email,
      events: events.map((e) => ({
        id: e.iCalUId || e.id, at: utc(e.start?.dateTime) ?? '', cancelled: !!e.isCancelled, organizer: party(e.organizer), isOrganizer: !!e.isOrganizer,
        response: e.responseStatus?.response ?? null,
        attendees: (e.attendees ?? []).map((a) => { const p = party(a); return p ? { ...p, resource: a.type === 'resource' } : null }).filter((x): x is NonNullable<typeof x> => !!x),
      })).filter((e) => e.at),
      mails: [
        ...sent.map((m) => ({ id: m.internetMessageId || m.id, at: utc(m.sentDateTime) ?? '', out: true, from: null, to: [...(m.toRecipients ?? []), ...(m.ccRecipients ?? [])].map(party).filter((x): x is NonNullable<typeof x> => !!x), other: false })),
        ...inbox.map((m) => ({ id: m.internetMessageId || m.id, at: utc(m.receivedDateTime) ?? '', out: false, from: party(m.from), to: [...(m.toRecipients ?? []), ...(m.ccRecipients ?? [])].map(party).filter((x): x is NonNullable<typeof x> => !!x), other: m.inferenceClassification === 'other' })),
      ].filter((m) => m.at),
    }
  } catch (e) {
    setSetting(db, 'outlook_error', (e as Error).message)
    throw e
  }
  const file = path.join(os.tmpdir(), `kith-outlook-${process.pid}-${Date.now()}.json`)
  fs.writeFileSync(file, JSON.stringify(snap), { mode: 0o600 })
  try {
    const r = runImport(db, 'outlook', file)
    if (r.status === 'failed') setSetting(db, 'outlook_error', r.errors[0]?.msg.replace(/^FATAL:\s*/, '') ?? 'não deu pra importar')
    else { setSetting(db, 'outlook_synced_at', startedAt); setSetting(db, 'outlook_error', null) }
    return r
  } finally {
    fs.rmSync(file, { force: true })
  }
}

export async function syncOutlookIfStale(db: DB) {
  const s = outlookStatus(db)
  if (!s.connected || running) return
  if (s.syncedAt && Date.now() - Date.parse(s.syncedAt) < AUTO_EVERY) return
  if (Date.now() - lastAuto < 15 * 60 * 1000) return
  lastAuto = Date.now()
  await syncOutlook(db).catch((e) => { if (!(e instanceof OutlookError)) console.error('outlook: sincronização automática falhou', e) })
}
