import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DB } from '../../db'
import { runImport } from '../../importers'
import type { MeetingSnapshot } from '../../importers/shared/meetings'
import type { ImportResult } from '../../importers/shared/store'
import { getSetting, setSetting } from '../settings'
import { checkKey, KEY_SOURCES, listMeetings, ProviderError, type KeySource } from './providers'

// Fireflies e Fathom: a chave de API fica só no banco local; a sincronização busca as reuniões novas (na primeira
// vez, todas) e importa como o Granola. Roda ao conectar, no botão e sozinha ao abrir o app (no máximo a cada 6 h).

const AUTO_EVERY = 6 * 60 * 60 * 1000
const k = (s: KeySource, what: 'api_key' | 'email' | 'synced_at' | 'error') => `${s}_${what}`

export const isKeySource = (s: string): s is KeySource => (KEY_SOURCES as string[]).includes(s)
export const apiKeyOf = (db: DB, s: KeySource) => getSetting(db, k(s, 'api_key'))

export function keyStatus(db: DB, s: KeySource) {
  return { connected: !!apiKeyOf(db, s), email: getSetting(db, k(s, 'email')), syncedAt: getSetting(db, k(s, 'synced_at')), error: getSetting(db, k(s, 'error')) }
}

/** Confere a chave no serviço e guarda. */
export async function connectKey(db: DB, s: KeySource, key: string) {
  await checkKey(s, key.trim())
  setSetting(db, k(s, 'api_key'), key.trim())
  setSetting(db, k(s, 'error'), null)
}

export function disconnectKey(db: DB, s: KeySource) {
  for (const w of ['api_key', 'email', 'synced_at', 'error'] as const) setSetting(db, k(s, w), null)
}

const running = new Map<KeySource, Promise<ImportResult>>()
const lastAuto = new Map<KeySource, number>()

export function syncKeySource(db: DB, s: KeySource): Promise<ImportResult> {
  let p = running.get(s)
  if (!p) {
    p = run(db, s).finally(() => running.delete(s))
    running.set(s, p)
  }
  return p
}

async function run(db: DB, s: KeySource): Promise<ImportResult> {
  const key = apiKeyOf(db, s)
  if (!key) throw new ProviderError('a chave de API não está salva', 'bad_key')
  const startedAt = new Date().toISOString()
  const last = getSetting(db, k(s, 'synced_at'))
  // um dia de folga: pega a reunião processada logo depois da última sincronização
  const since = last ? new Date(Date.parse(last) - 24 * 60 * 60 * 1000).toISOString() : null
  let snap: MeetingSnapshot
  try {
    const r = await listMeetings(s, key, since)
    snap = { user_email: r.userEmail, meetings: r.meetings }
  } catch (e) {
    setSetting(db, k(s, 'error'), (e as Error).message)
    throw e
  }
  const file = path.join(os.tmpdir(), `kith-${s}-${process.pid}-${Date.now()}.json`)
  fs.writeFileSync(file, JSON.stringify(snap), { mode: 0o600 })
  try {
    const r = runImport(db, s, file)
    if (r.status === 'failed') setSetting(db, k(s, 'error'), r.errors[0]?.msg.replace(/^FATAL:\s*/, '') ?? 'não deu pra importar')
    else {
      setSetting(db, k(s, 'synced_at'), startedAt)
      setSetting(db, k(s, 'error'), null)
      if (snap.user_email) setSetting(db, k(s, 'email'), snap.user_email)
    }
    return r
  } finally {
    fs.rmSync(file, { force: true })
  }
}

/** Ao abrir o app: sincroniza o que estiver conectado e velho. Erro só fica registrado. */
export async function syncKeySourcesIfStale(db: DB) {
  for (const s of KEY_SOURCES) {
    const st = keyStatus(db, s)
    if (!st.connected || running.has(s)) continue
    if (st.syncedAt && Date.now() - Date.parse(st.syncedAt) < AUTO_EVERY) continue
    if (Date.now() - (lastAuto.get(s) ?? 0) < 15 * 60 * 1000) continue
    lastAuto.set(s, Date.now())
    await syncKeySource(db, s).catch((e) => { if (!(e instanceof ProviderError)) console.error(`${s}: sincronização automática falhou`, e) })
  }
}
