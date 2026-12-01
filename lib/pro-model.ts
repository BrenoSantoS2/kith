import type { DB } from '../db'
import { DECISION_LEVELS, SECTORS, type Sector } from '../db/classify'

// Dados do mapa profissional: setores -> empresas -> pessoas, mais os decisores que você conhece.

export type ProPerson = {
  id: number; name: string; tier: string; photoId: number | null; position: string | null; company: string | null
  companyKey: string | null; seniority: string | null; score: number
}
export type ProCompany = {
  key: string; name: string; sector: string; subsector: string | null; people: number; known: number; close: number
  decisionMakers: number; bestTier: string; score: number; logoFile: string | null; domain: string | null; top: { id: number; name: string; photoId: number | null; tier: string }[]
}
export type ProSector = { key: Sector; label: string; people: number; known: number; companies: ProCompany[]; totalCompanies: number }
export type ProModel = {
  sectors: ProSector[]
  decisionMakers: ProPerson[]
  people: Record<number, ProPerson>
  totals: { companies: number; decisionMakers: number; classified: number }
}

/** O canvas desenha só as principais; a lista mostra todas. */
const MAX_COMPANIES_PER_SECTOR = 2000
const MAX_DECISION_MAKERS = 24

export function loadProModel(db: DB): ProModel {
  const companies = db.prepare(`SELECT key, name, sector, subsector, people, known, close, decision_makers decisionMakers, best_tier bestTier, score, logo_file logoFile, domain FROM company ORDER BY score DESC`).all() as Omit<ProCompany, 'top'>[]
  const topStmt = db.prepare(`
    SELECT c.id, COALESCE(c.display_name, '—') name, s.photo_id photoId, s.tier FROM contact_stats s JOIN contact c ON c.id = s.contact_id
    WHERE s.company_key = ? AND COALESCE(s.person_id, s.contact_id) = s.contact_id AND s.is_self = 0
    ORDER BY CASE s.tier WHEN 'proximo' THEN 0 WHEN 'conhecido' THEN 1 ELSE 2 END, s.score DESC LIMIT 3`)

  const bySector = new Map<string, ProCompany[]>()
  for (const c of companies) {
    const list = bySector.get(c.sector) ?? []
    if (list.length < MAX_COMPANIES_PER_SECTOR) list.push({ ...c, top: topStmt.all(c.key) as ProCompany['top'] })
    bySector.set(c.sector, list)
  }
  const sectorStats = db.prepare(`
    SELECT sector, count(*) people, sum(tier != 'periferia') known FROM contact_stats
    WHERE sector IS NOT NULL AND COALESCE(person_id, contact_id) = contact_id AND is_self = 0 GROUP BY sector`).all() as { sector: string; people: number; known: number }[]
  const totalBySector = Object.fromEntries((db.prepare(`SELECT sector, count(*) n FROM company GROUP BY sector`).all() as { sector: string; n: number }[]).map((r) => [r.sector, r.n]))
  const sectors: ProSector[] = sectorStats
    .map((s) => ({ key: s.sector as Sector, label: SECTORS[s.sector as Sector] ?? s.sector, people: s.people, known: s.known, companies: bySector.get(s.sector) ?? [], totalCompanies: totalBySector[s.sector] ?? 0 }))
    .sort((a, b) => (a.key === 'outros' ? 1 : 0) - (b.key === 'outros' ? 1 : 0) || b.known - a.known)

  const personSql = `
    SELECT c.id, COALESCE(c.display_name, '—') name, s.tier, s.photo_id photoId, s.position, s.company, s.company_key companyKey, s.seniority, s.score
    FROM contact_stats s JOIN contact c ON c.id = s.contact_id WHERE COALESCE(s.person_id, s.contact_id) = s.contact_id AND s.is_self = 0`
  const levels = DECISION_LEVELS.map((l) => `'${l}'`).join(',')
  const decisionMakers = db.prepare(`${personSql} AND s.seniority IN (${levels}) AND s.tier != 'periferia'
    ORDER BY CASE s.tier WHEN 'proximo' THEN 0 ELSE 1 END, s.score DESC LIMIT ${MAX_DECISION_MAKERS}`).all() as ProPerson[]
  const people: Record<number, ProPerson> = {}
  for (const p of decisionMakers) people[p.id] = p
  const ids = new Set<number>()
  for (const s of sectors) for (const c of s.companies) for (const t of c.top) ids.add(t.id)
  if (ids.size) for (const p of db.prepare(`${personSql} AND c.id IN (SELECT value FROM json_each(?))`).all(JSON.stringify([...ids])) as ProPerson[]) people[p.id] = p

  return {
    sectors, decisionMakers, people,
    totals: {
      companies: companies.length,
      decisionMakers: db.prepare(`SELECT count(*) FROM contact_stats WHERE seniority IN (${levels}) AND COALESCE(person_id, contact_id) = contact_id AND is_self = 0`).pluck().get() as number,
      classified: sectorStats.reduce((a, s) => a + (s.sector === 'outros' ? 0 : s.people), 0),
    },
  }
}
