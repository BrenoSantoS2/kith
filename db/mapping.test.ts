import { beforeEach, describe, expect, it } from 'vitest'
import { detectSelf } from '../importers/whatsapp'
import { openDb, refreshStats, type DB } from '.'
import { isNamed, normalizeCompany, SMALL_GROUP_MAX } from './mapping'

let db: DB
let seq = 0

function person(name: string | null, extra: Record<string, unknown> = {}, company: string | null = null): number {
  return Number(db.prepare(`INSERT INTO contact(source, source_id, display_name, company, extra_json) VALUES ('whatsapp', ?, ?, ?, ?)`)
    .run(`p${++seq}`, name, company, JSON.stringify(extra)).lastInsertRowid)
}
function group(title: string, members: number[], memberCount = members.length): number {
  const id = Number(db.prepare(`INSERT INTO thread(source, source_thread_id, title, is_group, member_count) VALUES ('whatsapp', ?, ?, 1, ?)`)
    .run(`g${++seq}@g.us`, title, memberCount).lastInsertRowid)
  for (const m of members) db.prepare(`INSERT INTO thread_member(thread_id, contact_id) VALUES (?, ?)`).run(id, m)
  return id
}
function msg(contactId: number | null, threadId: number | null, direction: 'in' | 'out', ts = new Date().toISOString()) {
  db.prepare(`INSERT INTO interaction(contact_id, thread_id, source, ext_id, timestamp, direction) VALUES (?, ?, 'whatsapp', ?, ?, ?)`)
    .run(contactId, threadId, `m${++seq}`, ts, direction)
}
const circleOf = (threadId: number) =>
  db.prepare(`SELECT c.* FROM circle c JOIN circle_thread ct ON ct.circle_id = c.id WHERE ct.thread_id = ?`).get(threadId) as any
const stats = (id: number) => db.prepare(`SELECT * FROM contact_stats WHERE contact_id = ?`).get(id) as any

beforeEach(() => {
  db = openDb(':memory:')
  seq = 0
})

describe('círculos', () => {
  it('funde o mesmo grupo recriado e não encadeia por grupo-ponte', () => {
    const fam = [1, 2, 3, 4, 5].map((i) => person(`Família ${i}`))
    const amigos = [1, 2, 3, 4, 5, 6].map((i) => person(`Amigo ${i}`))
    const g1 = group('Família', fam)
    const g2 = group('Família (novo)', fam) // mesmo grupo recriado
    const g3 = group('Amigos', amigos)
    const aniversario = group('Aniversário 18/10', [...fam, ...amigos]) // ponte entre os dois
    refreshStats(db)
    expect(circleOf(g1).id).toBe(circleOf(g2).id)
    // família e amigos continuam separados mesmo com o aniversário juntando todo mundo
    expect(circleOf(g1).id).not.toBe(circleOf(g3).id)
    // o aniversário tem gente dos dois: é um círculo próprio, não engole nem é engolido
    expect(circleOf(aniversario).id).not.toBe(circleOf(g3).id)
    expect(circleOf(aniversario).id).not.toBe(circleOf(g1).id)
  })

  it('círculo é um grupo real: grupos com gente diferente não se fundem', () => {
    const [mae, pai, mari, gabi, nanda] = ['Mãe', 'Pai', 'Mari', 'Gabi', 'Nanda'].map((n) => person(n))
    const nos5 = group('Nós 5', [mae, pai, mari, gabi])
    const filhos = group('Filhos', [pai, mari, gabi]) // subgrupo: continua sendo outro grupo
    const neve = group('Família na neve', [pai, mari, gabi, nanda]) // tem a Nanda
    const nos5Novo = group('Nós 5 (novo)', [mae, pai, mari, gabi]) // mesmo grupo recriado: funde
    refreshStats(db)
    expect(circleOf(nos5Novo).id).toBe(circleOf(nos5).id)
    expect(circleOf(filhos).id).not.toBe(circleOf(nos5).id)
    expect(circleOf(neve).id).not.toBe(circleOf(nos5).id)
    const members = db.prepare(`SELECT contact_id FROM circle_member WHERE circle_id = ?`).pluck().all(circleOf(nos5).id)
    expect(members).not.toContain(nanda)
  })

  it('ex-membro (saiu do grupo) não entra no círculo', () => {
    const ppl = [1, 2, 3, 4].map((i) => person(`Conselho ${i}`))
    const saiu = person('Saiu Do Grupo')
    const g = group('Conselho', ppl)
    db.prepare(`INSERT INTO thread_member(thread_id, contact_id, active) VALUES (?, ?, 0)`).run(g, saiu)
    msg(saiu, g, 'in')
    refreshStats(db)
    const members = db.prepare(`SELECT contact_id FROM circle_member WHERE circle_id = ?`).pluck().all(circleOf(g).id)
    expect(members).not.toContain(saiu)
    expect(members).toEqual(expect.arrayContaining(ppl))
  })

  it('grupo grande vira comunidade', () => {
    const ppl = Array.from({ length: 5 }, (_, i) => person(`P${i}`))
    const g = group('Condomínio', ppl, SMALL_GROUP_MAX + 1)
    refreshStats(db)
    expect(circleOf(g).kind).toBe('comunidade')
  })

  it('nome vem do grupo mais movimentado; renomear sobrevive ao remapeamento', () => {
    const ppl = [1, 2, 3, 4].map((i) => person(`X${i}`))
    const quieto = group('Quieto', ppl)
    const ativo = group('Ativo', ppl)
    msg(ppl[0], ativo, 'in')
    refreshStats(db)
    const c = circleOf(quieto)
    expect(c.id).toBe(circleOf(ativo).id)
    expect(c.name).toBe('Ativo')
    db.prepare(`INSERT INTO circle_label(key, name) VALUES (?, ?)`).run(c.key, 'Galera')
    refreshStats(db)
    expect(circleOf(quieto).name).toBe('Galera')
    expect(JSON.parse(stats(ppl[0]).circles)).toEqual(['Galera'])
  })

  it('círculo escondido sai das tags da pessoa', () => {
    const ppl = [1, 2, 3].map((i) => person(`Y${i}`))
    const g = group('Trabalho', ppl)
    refreshStats(db)
    db.prepare(`INSERT INTO circle_label(key, hidden) VALUES (?, 1)`).run(circleOf(g).key)
    refreshStats(db)
    expect(stats(ppl[0]).circles).toBeNull()
  })

  it('empresa agrupa grafias diferentes', () => {
    const a = person('Ana', {}, 'Nubank')
    const b = person('Bia', {}, 'NUBANK S.A. - Squad Cartões')
    person('Caio', {}, 'Itaú')
    refreshStats(db)
    const c = db.prepare(`SELECT * FROM circle WHERE kind = 'empresa'`).all() as any[]
    expect(c).toHaveLength(1)
    expect(c[0]).toMatchObject({ name: 'Nubank', size: 2 })
    expect(JSON.parse(stats(a).circles)).toEqual(['Nubank'])
    expect(JSON.parse(stats(b).circles)).toEqual(['Nubank'])
  })
})

describe('camadas', () => {
  it('próximo, conhecido e periferia', () => {
    const falei = person('Falei')
    const semResposta = person('Sem Resposta')
    const doGrupo = person('Do Grupo')
    const semNome = person(null)
    const soNumero = person('+55 11 99999-0000')
    const soComunidade = person('Só Comunidade')
    const t = Number(db.prepare(`INSERT INTO thread(source, source_thread_id, is_group) VALUES ('whatsapp', 'x', 0)`).run().lastInsertRowid)
    msg(falei, t, 'out')
    msg(falei, t, 'in')
    const t2 = Number(db.prepare(`INSERT INTO thread(source, source_thread_id, is_group) VALUES ('whatsapp', 'y', 0)`).run().lastInsertRowid)
    msg(semResposta, t2, 'out')
    group('Pequeno', [doGrupo, semNome, soNumero])
    group('Gigante', [soComunidade], 500)
    refreshStats(db)
    expect(stats(falei).tier).toBe('proximo')
    expect(stats(semResposta).tier).toBe('conhecido') // mandou e não teve resposta
    expect(stats(doGrupo).tier).toBe('conhecido')
    expect(stats(semNome).tier).toBe('periferia')
    expect(stats(soNumero).tier).toBe('periferia')
    expect(stats(soComunidade).tier).toBe('periferia')
    expect(stats(falei).score).toBeGreaterThan(stats(doGrupo).score)
  })

  it('o dono da conta fica fora de tudo', () => {
    const eu = person('Eu', { is_self: true })
    const outros = [1, 2, 3].map((i) => person(`Z${i}`))
    group('G', [eu, ...outros])
    refreshStats(db)
    expect(stats(eu)).toMatchObject({ is_self: 1, tier: 'periferia', circles: null })
    expect(db.prepare(`SELECT size FROM circle`).pluck().get()).toBe(3)
  })

  it('mapeia banco vazio sem quebrar', () => {
    expect(() => refreshStats(db)).not.toThrow()
    expect(db.prepare(`SELECT count(*) FROM circle`).pluck().get()).toBe(0)
  })
})

describe('auxiliares', () => {
  it('isNamed', () => {
    expect(isNamed('João')).toBe(true)
    expect(isNamed('+55 (11) 98765-4321')).toBe(false)
    expect(isNamed('123@lid')).toBe(false)
    expect(isNamed('  ')).toBe(false)
  })
  it('normalizeCompany', () => {
    expect(normalizeCompany('Itaú Unibanco S.A.')).toBe('itau unibanco')
    expect(normalizeCompany('Acme Ltda - Vendas')).toBe('acme')
    expect(normalizeCompany('')).toBeNull()
  })
  it('detectSelf', () => {
    const s = (...ids: number[]) => new Set(ids)
    expect(detectSelf(new Map([['eu', s(1, 2, 3, 4, 5, 6)], ['outro', s(1, 2)]]))).toBe('eu')
    expect(detectSelf(new Map([['eu', s(1, 2, 3)]]))).toBeNull() // poucos grupos: não chuta
    expect(detectSelf(new Map([['a', s(1, 2, 3, 4, 5)], ['b', s(1, 2, 3, 4, 5)]]))).toBeNull() // ambíguo
  })
})
