import type { DB } from '../db'
import { anthropicKey, kithLicense } from './settings'

export type ShellData = {
  self: string | null
  selfPhoto: number | null
  counts: { proximo: number; conhecido: number; circles: number; pending: number }
  lastImport: string | null
  /** IA ligada (conta do Kith ou chave própria): o chat manda trechos da rede pra IA */
  chat: boolean
}

/** O que a sidebar mostra. Tolerante: banco vazio ou recém-criado devolve zeros. */
export function loadShellData(db: DB): ShellData {
  const me = db.prepare(`SELECT c.display_name name, s.photo_id photo FROM contact c JOIN contact_stats s ON s.contact_id = c.id WHERE s.is_self = 1 ORDER BY s.photo_id IS NULL, c.source = 'whatsapp' DESC LIMIT 1`).get() as { name: string | null; photo: number | null } | undefined
  const self = me?.name ?? undefined
  const tiers = Object.fromEntries((db.prepare(`SELECT tier, count(*) n FROM contact_stats WHERE is_self = 0 AND COALESCE(person_id, contact_id) = contact_id GROUP BY tier`).all() as { tier: string; n: number }[]).map((r) => [r.tier, r.n]))
  const total = db.prepare(`SELECT count(*) FROM circle c LEFT JOIN circle_label l ON l.key = c.key WHERE c.kind != 'comunidade' AND COALESCE(l.hidden, 0) = 0`).pluck().get() as number
  const lastImport = db.prepare(`SELECT max(imported_at) FROM source_import WHERE status != 'failed'`).pluck().get() as string | null
  return { self: self ?? null, selfPhoto: me?.photo ?? null, counts: { proximo: tiers.proximo ?? 0, conhecido: tiers.conhecido ?? 0, circles: total, pending: db.prepare(`SELECT count(*) FROM match_candidate`).pluck().get() as number }, lastImport, chat: !!anthropicKey(db) || !!kithLicense(db) }
}
