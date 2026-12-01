import type { DB } from '../db'
import { fold } from '../importers/shared/normalize'

export type TierFilter = 'pessoas' | 'proximo' | 'conhecido' | 'periferia' | 'todos'

export type ListParams = {
  q?: string; source?: string; hasConversation?: boolean; staleDays?: number; igMutual?: boolean
  tier?: TierFilter; circle?: string; sector?: string; subsector?: string; func?: string; seniority?: string; decision?: boolean; company?: string
  sort?: string; dir?: 'asc' | 'desc'; limit?: number; offset?: number
}

export type ContactRow = {
  id: number; source: string; display_name: string | null; company: string | null; position: string | null
  handle: string | null; phones: string | null; emails: string | null; msg_total: number; msg_out: number
  last_interaction: string | null; group_count: number; mutual: number | null; tier: string; score: number; circles: string | null
  sources: string | null; photo_id: number | null; co_logo: string | null; co_domain: string | null; co_name: string | null; sector: string | null; func: string | null; seniority: string | null
}

const SORTS: Record<string, string> = {
  score: 's.score', name: 'c.display_name COLLATE NOCASE', source: 'c.source', phone: 's.phones', email: 's.emails', handle: 'c.handle',
  company: 'COALESCE(s.company, c.company) COLLATE NOCASE', msg_total: 's.msg_total', msg_out: 's.msg_out',
  last_interaction: 's.last_interaction', group_count: 's.group_count', sector: 's.sector',
  seniority: `CASE s.seniority WHEN 'clevel' THEN 6 WHEN 'diretoria' THEN 5 WHEN 'gestao' THEN 4 WHEN 'pleno' THEN 3 WHEN 'junior' THEN 2 WHEN 'estagio' THEN 1 ELSE 0 END`, circles: 's.circles', tier: `CASE s.tier WHEN 'proximo' THEN 2 WHEN 'conhecido' THEN 1 ELSE 0 END`,
}
const TIERS: Record<TierFilter, string | null> = {
  pessoas: `s.tier IN ('proximo', 'conhecido')`, proximo: `s.tier = 'proximo'`, conhecido: `s.tier = 'conhecido'`, periferia: `s.tier = 'periferia'`, todos: null,
}

export function parseParams(sp: URLSearchParams): ListParams {
  const tier = sp.get('tier') as TierFilter | null
  return {
    q: sp.get('q') ?? undefined, source: sp.get('source') ?? undefined,
    hasConversation: sp.get('hasConversation') === '1', igMutual: sp.get('igMutual') === '1',
    staleDays: sp.get('staleDays') ? Number(sp.get('staleDays')) : undefined,
    tier: tier && tier in TIERS ? tier : 'pessoas', circle: sp.get('circle') ?? undefined,
    sector: sp.get('sector') ?? undefined, func: sp.get('func') ?? undefined, seniority: sp.get('seniority') ?? undefined,
    decision: sp.get('decision') === '1', company: sp.get('company') ?? undefined,
    sort: sp.get('sort') ?? undefined, dir: sp.get('dir') === 'asc' ? 'asc' : 'desc',
    limit: sp.get('limit') ? Number(sp.get('limit')) : undefined, offset: Number(sp.get('offset') ?? 0),
  }
}

function buildWhere(p: ListParams, withTier: boolean) {
  // uma linha por pessoa: contatos unidos a outro (db/people.ts) ficam dentro do principal
  const where: string[] = ['COALESCE(s.is_self, 0) = 0', 'COALESCE(s.person_id, c.id) = c.id']
  const args: Record<string, unknown> = {}
  const q = p.q?.trim()
  if (q) {
    fold(q).split(/\s+/).forEach((t, i) => {
      const digits = t.replace(/\D/g, '')
      args[`t${i}`] = `%${t}%`
      if (digits.length >= 4 && digits.length === t.replace(/[\s()+.-]/g, '').length) {
        args[`d${i}`] = `%${digits}%`
        where.push(`(s.search LIKE @t${i} OR s.search LIKE @d${i})`)
      } else where.push(`s.search LIKE @t${i}`)
    })
  }
  if (p.source) { where.push(`(c.source = @source OR EXISTS (SELECT 1 FROM json_each(COALESCE(s.sources, '[]')) WHERE value = @source))`); args.source = p.source }
  if (p.hasConversation) where.push(`s.msg_total > 0`)
  if (p.igMutual) where.push(`json_extract(c.extra_json, '$.mutual') = 1`)
  if (p.staleDays && p.staleDays > 0) {
    where.push(`s.last_interaction < @stale`)
    args.stale = new Date(Date.now() - p.staleDays * 86400e3).toISOString()
  }
  if (p.circle) {
    where.push(`c.id IN (SELECT cm.contact_id FROM circle_member cm JOIN circle ci ON ci.id = cm.circle_id WHERE ci.key = @circle)`)
    args.circle = p.circle
  }
  if (p.sector) { where.push(`s.sector = @sector`); args.sector = p.sector }
  if (p.subsector) { where.push(`s.subsector = @subsector`); args.subsector = p.subsector }
  if (p.func) { where.push(`s.func = @func`); args.func = p.func }
  if (p.seniority) { where.push(`s.seniority = @seniority`); args.seniority = p.seniority }
  if (p.decision) where.push(`s.seniority IN ('diretoria', 'clevel')`)
  if (p.company) { where.push(`s.company_key = @company`); args.company = p.company }
  const tier = withTier ? TIERS[p.tier ?? 'pessoas'] : null
  if (tier) where.push(tier)
  return { sql: `WHERE ${where.join(' AND ')}`, args }
}

export function listContacts(db: DB, p: ListParams) {
  const { sql, args } = buildWhere(p, true)
  const from = `FROM contact c LEFT JOIN contact_stats s ON s.contact_id = c.id ${sql}`
  const total = (db.prepare(`SELECT count(*) n ${from}`).get(args) as { n: number }).n
  const sort = SORTS[p.sort ?? ''] ?? SORTS.score
  const dir = p.dir === 'asc' ? 'ASC' : 'DESC'
  const limit = p.limit ?? 200
  const rows = db.prepare(`
    SELECT c.id, c.source, c.display_name, COALESCE(s.company, c.company) company, COALESCE(s.position, c.position) position,
      COALESCE(c.handle, (SELECT x.handle FROM contact x JOIN contact_stats xs ON xs.contact_id = x.id WHERE xs.person_id = c.id AND x.handle IS NOT NULL LIMIT 1)) handle,
      s.phones, s.emails, s.sources, s.photo_id, s.sector, s.func, s.seniority,
      (SELECT co.logo_file FROM company co WHERE co.key = s.company_key) co_logo, (SELECT co.domain FROM company co WHERE co.key = s.company_key) co_domain,
      (SELECT co.name FROM company co WHERE co.key = s.company_key) co_name,
      COALESCE(s.msg_total, 0) msg_total, COALESCE(s.msg_out, 0) msg_out, s.last_interaction,
      COALESCE(s.group_count, 0) group_count, json_extract(c.extra_json, '$.mutual') mutual,
      COALESCE(s.tier, 'periferia') tier, COALESCE(s.score, 0) score, s.circles
    ${from} ORDER BY ${sort} ${dir} NULLS LAST, s.score DESC, c.id LIMIT ${limit < 0 ? -1 : Math.min(limit, 1000)} OFFSET @offset
  `).all({ ...args, offset: p.offset ?? 0 }) as ContactRow[]

  // contagem por camada com os outros filtros aplicados, pros botões de camada
  const t = buildWhere(p, false)
  const tiers = Object.fromEntries((db.prepare(`SELECT COALESCE(s.tier, 'periferia') tier, count(*) n FROM contact c LEFT JOIN contact_stats s ON s.contact_id = c.id ${t.sql} GROUP BY 1`).all(t.args) as { tier: string; n: number }[]).map((r) => [r.tier, r.n]))
  const circleName = p.circle ? (db.prepare(`SELECT name FROM circle WHERE key = ?`).pluck().get(p.circle) as string | undefined) ?? null : null
  return { total, rows, tiers, circleName }
}
