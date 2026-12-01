import type { DB } from '../db'
import { FUNCTIONS, SECTORS, SENIORITY, SUBSECTORS } from '../db/classify'

export type CompanyRow = {
  key: string; name: string; sector: string; subsector: string | null; people: number; known: number; close: number
  decisionMakers: number; bestTier: string; best: { id: number; name: string | null; photoId: number | null; tier: string } | null
  last: string | null; score: number; edited: boolean; logoFile: string | null; domain: string | null; domainSource: string | null
}

export function listCompanies(db: DB): CompanyRow[] {
  const rows = db.prepare(`
    SELECT co.key, co.name, co.sector, co.subsector, co.people, co.known, co.close, co.decision_makers decisionMakers, co.best_tier bestTier,
      co.last_interaction last, co.score, co.logo_file logoFile, co.domain, co.domain_source domainSource, co.best_contact_id bestId, c.display_name bestName, s.photo_id bestPhoto, s.tier bestTierP,
      l.sector IS NOT NULL edited
    FROM company co LEFT JOIN contact c ON c.id = co.best_contact_id LEFT JOIN contact_stats s ON s.contact_id = co.best_contact_id
    LEFT JOIN company_label l ON l.key = co.key ORDER BY co.score DESC, co.people DESC`).all() as (Omit<CompanyRow, 'best' | 'edited'> & { bestId: number | null; bestName: string | null; bestPhoto: number | null; bestTierP: string | null; edited: number })[]
  return rows.map(({ bestId, bestName, bestPhoto, bestTierP, edited, ...r }) => ({
    ...r, edited: !!edited, best: bestId ? { id: bestId, name: bestName, photoId: bestPhoto, tier: bestTierP ?? 'periferia' } : null,
  }))
}

export type Introducer = { id: number; name: string | null; photoId: number | null; via: string }
export type CompanyPerson = {
  id: number; name: string | null; photoId: number | null; tier: string; position: string | null; func: string | null; seniority: string | null
  sources: string[]; msgTotal: number; last: string | null; introducers: Introducer[]
}

/** Quem pode te apresentar a uma pessoa: próximos seus na mesma empresa ou num círculo em comum com ela. */
export function introducersFor(db: DB, personId: number, companyKey: string | null, limit = 3): Introducer[] {
  const out: Introducer[] = []
  const seen = new Set<number>([personId])
  if (companyKey) {
    for (const r of db.prepare(`
      SELECT c.id, c.display_name name, s.photo_id photoId FROM contact_stats s JOIN contact c ON c.id = s.contact_id
      WHERE s.company_key = ? AND s.tier = 'proximo' AND s.is_self = 0 AND COALESCE(s.person_id, s.contact_id) = s.contact_id AND s.contact_id != ?
      ORDER BY s.score DESC LIMIT ?`).all(companyKey, personId, limit) as Omit<Introducer, 'via'>[]) {
      if (!seen.has(r.id)) { seen.add(r.id); out.push({ ...r, via: 'trabalha lá' }) }
    }
  }
  if (out.length < limit) {
    for (const r of db.prepare(`
      SELECT c.id, c.display_name name, s2.photo_id photoId, ci.name circle FROM circle_member cm1
      JOIN circle ci ON ci.id = cm1.circle_id AND ci.kind = 'grupos'
      JOIN circle_member cm2 ON cm2.circle_id = cm1.circle_id AND cm2.contact_id != cm1.contact_id
      JOIN contact_stats s2 ON s2.contact_id = cm2.contact_id AND s2.tier = 'proximo' AND s2.is_self = 0
      JOIN contact c ON c.id = cm2.contact_id
      WHERE cm1.contact_id = ? ORDER BY ci.size ASC, s2.score DESC LIMIT 20`).all(personId) as (Omit<Introducer, 'via'> & { circle: string })[]) {
      if (out.length >= limit) break
      if (!seen.has(r.id)) { seen.add(r.id); out.push({ id: r.id, name: r.name, photoId: r.photoId, via: `em ${r.circle}` }) }
    }
  }
  return out
}

export type CompanyDetail = CompanyRow & { autoSector: string; members: CompanyPerson[] }

const SEN_ORDER = `CASE s.seniority WHEN 'clevel' THEN 0 WHEN 'diretoria' THEN 1 WHEN 'gestao' THEN 2 WHEN 'pleno' THEN 3 WHEN 'junior' THEN 4 ELSE 5 END`

export function loadCompany(db: DB, key: string): CompanyDetail | null {
  const row = listCompanies(db).find((c) => c.key === key)
  if (!row) return null
  const people = db.prepare(`
    SELECT c.id, c.display_name name, s.photo_id photoId, s.tier, s.position, s.func, s.seniority, COALESCE(s.sources, json_array(c.source)) sources,
      s.msg_total msgTotal, s.last_interaction last
    FROM contact_stats s JOIN contact c ON c.id = s.contact_id
    WHERE s.company_key = ? AND COALESCE(s.person_id, s.contact_id) = s.contact_id AND s.is_self = 0
    ORDER BY CASE s.tier WHEN 'proximo' THEN 0 WHEN 'conhecido' THEN 1 ELSE 2 END, ${SEN_ORDER}, s.score DESC`).all(key) as (Omit<CompanyPerson, 'sources' | 'introducers'> & { sources: string })[]
  const label = db.prepare(`SELECT sector FROM company_label WHERE key = ? AND sector IS NOT NULL`).pluck().get(key) as string | undefined
  return {
    ...row,
    autoSector: label ? '(editado)' : row.sector,
    members: people.map((p) => ({
      ...p, sources: JSON.parse(p.sources) as string[],
      introducers: p.tier === 'proximo' ? [] : introducersFor(db, p.id, key),
    })),
  }
}

export function setCompanyDomain(db: DB, key: string, domain: string | null) {
  db.prepare(`INSERT INTO company_label(key, domain) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET domain = excluded.domain`).run(key, domain)
  db.prepare(`DELETE FROM company_label WHERE key = ? AND sector IS NULL AND domain IS NULL`).run(key)
}

export function setCompanySector(db: DB, key: string, sector: string | null, subsector: string | null) {
  if (sector === null) {
    db.prepare(`UPDATE company_label SET sector = NULL, subsector = NULL WHERE key = ?`).run(key)
    db.prepare(`DELETE FROM company_label WHERE key = ? AND sector IS NULL AND domain IS NULL`).run(key)
  } else {
    if (!(sector in SECTORS)) throw new Error(`setor inválido: ${sector}`)
    if (subsector && !(subsector in SUBSECTORS)) throw new Error(`subsetor inválido: ${subsector}`)
    db.prepare(`INSERT INTO company_label(key, sector, subsector) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET sector = excluded.sector, subsector = excluded.subsector`).run(key, sector, subsector)
  }
}

export const LABELS = { sectors: SECTORS, subsectors: SUBSECTORS, functions: FUNCTIONS, seniority: SENIORITY }
