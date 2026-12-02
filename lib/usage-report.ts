import type { DB } from '../db'
import { getSetting, KITH_API, kithLicense, setSetting } from './settings'

// Resumo de uso que o app manda pro servidor do Kith (só com conta ligada): quais fontes foram conectadas, quantos
// contatos vieram de cada uma e quando foi a última importação, o tamanho da rede (próximos e conhecidos), quantas
// conversas com a IA existem e a versão do app. Só nomes de fonte e números: nunca contatos, nomes ou conversas.
// O servidor guarda o último resumo de cada conta (kithapp.co, api/app/usage) pro admin ter uma ideia do uso.

export type UsageReport = {
  version: string
  sources: { source: string; contacts: number; imports: number; failed: number; last: string | null }[]
  totals: { proximo: number; conhecido: number; chats: number }
}

export function usageSnapshot(db: DB): UsageReport {
  const runs = db.prepare(`
    SELECT source, count(*) imports, sum(status = 'failed') failed, max(CASE WHEN status != 'failed' THEN imported_at END) last
    FROM source_import WHERE status != 'running' GROUP BY source`).all() as { source: string; imports: number; failed: number; last: string | null }[]
  const contacts = new Map((db.prepare(`SELECT source, count(*) n FROM contact GROUP BY source`).all() as { source: string; n: number }[]).map((r) => [r.source, r.n]))
  const tiers = new Map((db.prepare(`SELECT tier, count(*) n FROM contact_stats WHERE is_self = 0 AND COALESCE(person_id, contact_id) = contact_id GROUP BY tier`).all() as { tier: string; n: number }[]).map((r) => [r.tier, r.n]))
  return {
    version: process.env.KITH_APP_VERSION || 'dev',
    sources: runs.map((r) => ({ source: r.source, contacts: contacts.get(r.source) ?? 0, imports: r.imports, failed: r.failed ?? 0, last: r.last })),
    totals: { proximo: tiers.get('proximo') ?? 0, conhecido: tiers.get('conhecido') ?? 0, chats: db.prepare(`SELECT count(*) FROM chat`).pluck().get() as number },
  }
}

const EVERY_MS = 12 * 3600_000

/** Manda o resumo, no máximo duas vezes por dia (force: depois de importar ou de entrar na conta). Nunca lança. */
export async function reportUsage(db: DB, { force = false } = {}) {
  try {
    const license = kithLicense(db)
    if (!license) return
    const last = getSetting(db, 'usage_reported_at')
    if (!force && last && Date.now() - Date.parse(last) < EVERY_MS) return
    // marca antes de mandar: várias páginas abrindo juntas não disparam vários envios
    setSetting(db, 'usage_reported_at', new Date().toISOString())
    await fetch(`${KITH_API}/api/app/usage`, {
      method: 'POST',
      headers: { 'x-kith-license': license, 'content-type': 'application/json' },
      body: JSON.stringify(usageSnapshot(db)),
      signal: AbortSignal.timeout(8000),
    })
  } catch {
    // sem internet ou servidor fora: tenta de novo na próxima vez
  }
}
