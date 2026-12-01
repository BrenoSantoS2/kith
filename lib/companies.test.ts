import { beforeEach, describe, expect, it } from 'vitest'
import { openDb, refreshStats, type DB } from '../db'
import { introducersFor, listCompanies, loadCompany, setCompanyDomain, setCompanySector } from './companies'

let db: DB
let seq = 0
function person(name: string, company: string | null, position: string | null, opts: { out?: boolean } = {}) {
  const id = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name, company, position, connected_on) VALUES ('linkedin', ?, ?, ?, ?, '2024-01-01')`)
    .run(`u${++seq}`, name, company, position).lastInsertRowid)
  if (opts.out) {
    const t = Number(db.prepare(`INSERT INTO thread(source, source_thread_id, is_group) VALUES ('linkedin', ?, 0)`).run(`t${seq}`).lastInsertRowid)
    for (const d of ['out', 'in']) db.prepare(`INSERT INTO interaction(contact_id, thread_id, source, ext_id, timestamp, direction) VALUES (?, ?, 'linkedin', ?, ?, ?)`).run(id, t, `m${seq}${d}`, new Date().toISOString(), d)
  }
  return id
}

beforeEach(() => {
  db = openDb(':memory:')
  seq = 0
})

describe('empresas', () => {
  it('agrega por empresa com setor, próximos e decisores', () => {
    const ana = person('Ana Lima', 'BTG Pactual', 'Associate', { out: true })
    person('Bruno Reis', 'BTG Pactual S.A.', 'Managing Director')
    person('Caio Dias', 'Kaszek', 'Partner')
    refreshStats(db)
    const btg = listCompanies(db).find((c) => c.name.startsWith('BTG'))!
    expect(btg).toMatchObject({ sector: 'financas', subsector: 'banco', people: 2, close: 1, decisionMakers: 1 })
    expect(btg.best?.id).toBe(ana)
  })

  it('quem te apresenta: próximo na mesma empresa', () => {
    const ana = person('Ana Lima', 'BTG Pactual', 'Associate', { out: true })
    const bruno = person('Bruno Reis', 'BTG Pactual', 'Managing Director')
    refreshStats(db)
    const c = loadCompany(db, 'btg pactual')!
    const b = c.members.find((m) => m.id === bruno)!
    expect(b.introducers).toEqual([expect.objectContaining({ id: ana, via: 'trabalha lá' })])
    expect(c.members.find((m) => m.id === ana)!.introducers).toEqual([]) // próximo: você fala direto
    expect(introducersFor(db, bruno, null)).toEqual([])
  })

  it('correção de setor vale pra empresa e sobrevive a refresh', () => {
    const p = person('Duda Melo', 'Xyzzy', 'Analyst')
    refreshStats(db)
    expect(db.prepare(`SELECT sector FROM contact_stats WHERE contact_id = ?`).pluck().get(p)).toBe('outros')
    setCompanySector(db, 'xyzzy', 'saude', null)
    refreshStats(db)
    expect(db.prepare(`SELECT sector FROM contact_stats WHERE contact_id = ?`).pluck().get(p)).toBe('saude')
    expect(listCompanies(db)[0]).toMatchObject({ sector: 'saude', edited: true })
    setCompanySector(db, 'xyzzy', null, null)
    refreshStats(db)
    expect(db.prepare(`SELECT sector FROM contact_stats WHERE contact_id = ?`).pluck().get(p)).toBe('outros')
    expect(() => setCompanySector(db, 'xyzzy', 'inventado', null)).toThrow()
  })

  it('domínio: email corporativo > nada; manual ganha de tudo; correção de setor não apaga domínio', () => {
    const p = person('Eva Rocha', 'Springs Co', 'Founder')
    db.prepare(`INSERT INTO contact_email VALUES (?, 'eva@springs.co')`).run(p)
    const q = person('Fabio Lins', 'Springs Co', 'Engineer')
    db.prepare(`INSERT INTO contact_email VALUES (?, 'fabio@gmail.com')`).run(q)
    refreshStats(db)
    const domain = () => db.prepare(`SELECT domain || '|' || domain_source FROM company WHERE key = 'springs co'`).pluck().get()
    expect(domain()).toBe('springs.co|email')
    setCompanyDomain(db, 'springs co', 'springsco.com')
    setCompanySector(db, 'springs co', 'tech', 'startup')
    setCompanySector(db, 'springs co', null, null)
    refreshStats(db)
    expect(domain()).toBe('springsco.com|manual')
    setCompanyDomain(db, 'springs co', null)
    refreshStats(db)
    expect(domain()).toBe('springs.co|email')
    expect(db.prepare(`SELECT count(*) FROM company_label`).pluck().get()).toBe(0)
  })
})
