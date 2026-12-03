import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DB } from '../../db'
import { runImport } from '../../importers'
import type { GranolaSnapshot } from '../../importers/granola'
import { MAX_MEETING } from '../../importers/google'
import { parseMeetings, type Meeting } from '../../importers/granola/parse'
import type { ImportResult } from '../../importers/shared/store'
import { getSetting, setSetting } from '../settings'
import { GranolaError, GranolaSession, granolaStatus } from './mcp'

// Sincroniza o Granola: busca pelo MCP as reuniões em que você estava (as novas e as editadas desde a última vez;
// na primeira, todo o histórico que o plano libera) e importa como as outras fontes (importers/granola).

/** Com o app aberto, sincroniza sozinho no máximo a cada tanto. */
const AUTO_EVERY = 6 * 60 * 60 * 1000
const MAX_PAGES = 100

let running: Promise<ImportResult> | null = null
/** Última tentativa automática: erro (sem internet, limite do plano) não vira uma tentativa por página aberta. */
let lastAuto = 0

/** Uma sincronização por vez: quem chamar durante uma em andamento recebe o resultado dela. */
export function syncGranola(db: DB): Promise<ImportResult> {
  running ??= run(db).finally(() => { running = null })
  return running
}

async function run(db: DB): Promise<ImportResult> {
  const startedAt = new Date().toISOString()
  const last = getSetting(db, 'granola_synced_at')
  // um dia de folga: pega nota editada logo depois da última sincronização
  const since = last ? new Date(Date.parse(last) - 24 * 60 * 60 * 1000).toISOString() : '2000-01-01'
  const session = new GranolaSession(db)
  const meetings: Meeting[] = []
  let userEmail: string | null = null
  try {
    let cursor: string | null = null
    for (let pages = 0; pages < MAX_PAGES; pages++) {
      // com cursor, o Granola reaproveita os filtros da primeira página
      const args = cursor ? { cursor } : { updated_after: since, attended_only: true, limit: 100, max_participants: MAX_MEETING + 5 }
      const page = parseMeetings(await session.call('search_meetings', args))
      userEmail ??= page.userEmail
      meetings.push(...page.meetings)
      if (!page.hasMore || !page.nextCursor) break
      cursor = page.nextCursor
    }
  } catch (e) {
    setSetting(db, 'granola_error', (e as Error).message)
    throw e
  }
  const file = path.join(os.tmpdir(), `kith-granola-${process.pid}-${Date.now()}.json`)
  fs.writeFileSync(file, JSON.stringify({ user_email: userEmail, meetings } satisfies GranolaSnapshot), { mode: 0o600 })
  try {
    const r = runImport(db, 'granola', file)
    if (r.status === 'failed') setSetting(db, 'granola_error', r.errors[0]?.msg.replace(/^FATAL:\s*/, '') ?? 'não deu pra importar')
    else { setSetting(db, 'granola_synced_at', startedAt); setSetting(db, 'granola_error', null) }
    return r
  } finally {
    fs.rmSync(file, { force: true })
  }
}

/** Ao abrir o app: sincroniza se estiver conectado e a última vez já tiver ficado velha. Erro só fica registrado. */
export async function syncGranolaIfStale(db: DB) {
  const s = granolaStatus(db)
  if (!s.connected || running) return
  if (s.syncedAt && Date.now() - Date.parse(s.syncedAt) < AUTO_EVERY) return
  if (Date.now() - lastAuto < 15 * 60 * 1000) return
  lastAuto = Date.now()
  try {
    await syncGranola(db)
  } catch (e) {
    if (!(e instanceof GranolaError)) console.error('granola: sincronização automática falhou', e)
  }
}
