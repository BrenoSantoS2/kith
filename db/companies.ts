import type Database from 'better-sqlite3'
import { classify, DECISION_LEVELS, fold, SECTORS, SUBSECTORS, type Sector } from './classify'
import { normalizeCompany } from './mapping'
import { GENERIC_EMAIL, isPlaceholderCompany, knownDomainFor, localLogoFor, openLogoFor } from './logos'

type DB = Database.Database

const TIER_RANK: Record<string, number> = { proximo: 2, conhecido: 1, periferia: 0 }

/**
 * Classifica cada pessoa (setor/função/senioridade) e agrega as empresas.
 * Roda depois do mapeamento, sobre as pessoas unificadas (contato principal).
 */
function buildCompanies(db: DB) {
  const labels = new Map((db.prepare(`SELECT key, sector, subsector, domain FROM company_label`).all() as { key: string; sector: string | null; subsector: string | null; domain: string | null }[]).map((l) => [l.key, l]))
  const people = db.prepare(`
    SELECT s.contact_id id, s.company, s.position, s.tier, s.score, s.last_interaction last, s.is_self, s.emails
    FROM contact_stats s WHERE COALESCE(s.person_id, s.contact_id) = s.contact_id AND (s.company IS NOT NULL OR s.position IS NOT NULL)`).all() as
    { id: number; company: string | null; position: string | null; tier: string; score: number; last: string | null; is_self: number; emails: string | null }[]

  type Agg = { names: Map<string, number>; emailDomains: Map<string, number>; sector: Sector; subsector: string | null; people: number; known: number; close: number; dm: number; best: { id: number; rank: number; score: number } | null; last: string | null; score: number }
  const companies = new Map<string, Agg>()
  const upd = db.prepare(`UPDATE contact_stats SET sector = ?, subsector = ?, func = ?, seniority = ?, company_key = ?,
    search = COALESCE(search, '') || ' ' || ? WHERE contact_id = ?`)

  db.transaction(() => {
    db.exec(`UPDATE contact_stats SET sector = NULL, subsector = NULL, func = NULL, seniority = NULL, company_key = NULL; DELETE FROM company;`)
    for (const p of people) {
      if (p.is_self) continue
      const key = normalizeCompany(p.company)
      const c = classify(p.company, p.position)
      const label = key ? labels.get(key) : undefined
      const sector = (label?.sector as Sector | null) ?? c.sector
      const subsector = label?.sector ? label.subsector ?? null : c.subsector
      // presidente de liga estudantil não é C-level
      const seniority = subsector === 'entidade' ? 'estagio' : c.seniority
      const words = [SECTORS[sector], subsector ? SUBSECTORS[subsector] : null].filter(Boolean).join(' ')
      upd.run(sector, subsector, c.func, seniority, key, fold(words), p.id)
      if (!key) continue
      const a = companies.get(key) ?? { names: new Map(), emailDomains: new Map(), sector, subsector, people: 0, known: 0, close: 0, dm: 0, best: null, last: null, score: 0 }
      const original = p.company!.split(/\s[-–|·]\s/)[0].trim()
      a.names.set(original, (a.names.get(original) ?? 0) + 1)
      // email corporativo de quem trabalha lá denuncia o domínio da empresa
      for (const e of (p.emails ?? '').split(/\s+/)) {
        const d = e.split('@')[1]
        if (d && !GENERIC_EMAIL.has(d)) a.emailDomains.set(d, (a.emailDomains.get(d) ?? 0) + 1)
      }
      a.people++
      if (p.tier !== 'periferia') a.known++
      if (p.tier === 'proximo') a.close++
      if (seniority && DECISION_LEVELS.includes(seniority)) a.dm++
      const rank = TIER_RANK[p.tier] ?? 0
      if (!a.best || rank > a.best.rank || (rank === a.best.rank && p.score > a.best.score)) a.best = { id: p.id, rank, score: p.score }
      if (p.last && (!a.last || p.last > a.last)) a.last = p.last
      a.score += 1 + rank * 3 + (seniority && DECISION_LEVELS.includes(seniority) ? 2 : 0)
      companies.set(key, a)
    }
    const ins = db.prepare(`INSERT INTO company(key, name, sector, subsector, people, known, close, decision_makers, best_tier, best_contact_id, last_interaction, score, logo_file, domain, domain_source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    const tierName = ['periferia', 'conhecido', 'proximo']
    for (const [key, a] of companies) {
      const name = [...a.names.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0][0]
      const manual = labels.get(key)?.domain
      const known = knownDomainFor(key)
      const fromEmail = [...a.emailDomains.entries()].sort((x, y) => y[1] - x[1])[0]?.[0]
      const [domain, source] = manual ? [manual, 'manual'] : isPlaceholderCompany(key) ? ['none', 'placeholder'] : known ? [known, 'dicionario'] : fromEmail ? [fromEmail, 'email'] : [null, null]
      ins.run(key, name, a.sector, a.subsector, a.people, a.known, a.close, a.dm, tierName[a.best?.rank ?? 0], a.best?.id ?? null, a.last, a.score,
        localLogoFor(key) ?? openLogoFor(name), domain, source)
    }
  })()
  return { people: people.length, companies: companies.size }
}

/**
 * Classifica pessoas e agrega empresas. Quem não tem empresa (ex.: só veio do Gmail/Agenda) mas usa
 * email corporativo de uma empresa conhecida (@btgpactual.com) passa a contar como de lá.
 */
export function rebuildCompanies(db: DB) {
  let result = buildCompanies(db)
  const byDomain = new Map<string, string | null>()
  for (const c of db.prepare(`SELECT domain, name FROM company WHERE domain IS NOT NULL AND domain != 'none'`).all() as { domain: string; name: string }[]) {
    byDomain.set(c.domain, byDomain.has(c.domain) ? null : c.name) // domínio de 2 empresas: ambíguo, não usa
  }
  if (!byDomain.size) return result
  const companyFor = (email: string) => {
    let d = email.split('@')[1]
    while (d && d.includes('.')) {
      const name = byDomain.get(d)
      if (name !== undefined) return name
      d = d.slice(d.indexOf('.') + 1) // br.btgpactual.com -> btgpactual.com
    }
    return null
  }
  const upd = db.prepare(`UPDATE contact_stats SET company = ? WHERE contact_id = ?`)
  let assigned = 0
  for (const p of db.prepare(`SELECT contact_id id, emails FROM contact_stats WHERE company IS NULL AND emails IS NOT NULL AND is_self = 0
    AND COALESCE(person_id, contact_id) = contact_id`).all() as { id: number; emails: string }[]) {
    for (const e of p.emails.split(/\s+/)) {
      const name = companyFor(e)
      if (name) { upd.run(name, p.id); assigned++; break }
    }
  }
  if (assigned) result = { ...buildCompanies(db), byEmailDomain: assigned } as typeof result & { byEmailDomain: number }
  return result
}
