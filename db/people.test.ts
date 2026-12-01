import { beforeEach, describe, expect, it } from 'vitest'
import { openDb, refreshStats, type DB } from '.'
import { nameTokens, scoreNames } from './people'

let db: DB
let seq = 0

function wa(name: string, opts: { saved?: boolean; phone?: string; self?: boolean } = {}): number {
  const extra = { saved_name: opts.saved === false ? null : name, push_name: opts.saved === false ? name : null, is_self: opts.self || undefined }
  const id = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name, extra_json) VALUES ('whatsapp', ?, ?, ?)`)
    .run(`${++seq}@s.whatsapp.net`, name, JSON.stringify(extra)).lastInsertRowid)
  if (opts.phone) db.prepare(`INSERT INTO contact_phone(contact_id, raw, e164, match_key) VALUES (?, ?, ?, ?)`).run(id, opts.phone, opts.phone, opts.phone)
  return id
}
function li(name: string, company: string | null = null): number {
  const [first, ...rest] = name.split(' ')
  return Number(db.prepare(`INSERT INTO contact(source, source_id, display_name, first_name, last_name, company, connected_on) VALUES ('linkedin', ?, ?, ?, ?, ?, '2024-01-01')`)
    .run(`https://www.linkedin.com/in/p${++seq}`, name, first, rest.join(' '), company).lastInsertRowid)
}
function vcard(name: string, phone: string): number {
  const id = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name) VALUES ('vcard', ?, ?)`).run(`v${++seq}`, name).lastInsertRowid)
  db.prepare(`INSERT INTO contact_phone(contact_id, raw, e164, match_key) VALUES (?, ?, ?, ?)`).run(id, phone, phone, phone)
  return id
}
const person = (id: number) => db.prepare(`SELECT person_id FROM contact_stats WHERE contact_id = ?`).pluck().get(id) as number
const candidates = () => db.prepare(`SELECT a_id, b_id, reason FROM match_candidate`).all() as { a_id: number; b_id: number; reason: string }[]
const key = (id: number) => db.prepare(`SELECT source || ':' || source_id FROM contact WHERE id = ?`).pluck().get(id) as string
function decide(a: number, b: number, decision: 'same' | 'different') {
  const [x, y] = [key(a), key(b)].sort()
  db.prepare(`INSERT OR REPLACE INTO match_decision VALUES (?, ?, ?, ?)`).run(x, y, decision, new Date().toISOString())
}

beforeEach(() => {
  db = openDb(':memory:')
  seq = 0
})

describe('scoreNames', () => {
  const s = (a: string, b: string, company = '') => scoreNames(nameTokens(a), nameTokens(b), nameTokens(company))
  it('idêntico ignorando acento e caixa', () => expect(s('joão silva', 'João Silva')?.score).toBeGreaterThanOrEqual(0.97))
  it('contido', () => expect(s('Pedro Alves', 'Pedro Henrique Alves')?.score).toBeGreaterThanOrEqual(0.9))
  it('apelido + sobrenome fica abaixo do automático', () => {
    const r = s('Gui Almeida', 'Guilherme Almeida')
    expect(r?.score).toBeGreaterThanOrEqual(0.7)
    expect(r?.score).toBeLessThan(0.9)
  })
  it('diminutivo', () => expect(s('Felipinho Vianna', 'Felipe Vianna')?.score).toBeGreaterThanOrEqual(0.7))
  it('nome + empresa', () => expect(s('Guilherme BTG', 'Guilherme Souza', 'BTG Pactual')?.reason).toBe('nome + empresa'))
  it('só primeiro nome não basta', () => expect(s('Leo', 'Leonardo Silva')).toBeNull())
  it('sobrenomes diferentes não batem', () => expect(s('Pedro Silva', 'Pedro Souza')).toBeNull())
  it('partículas não contam', () => expect(s('Maria Silva', 'Maria da Silva')?.score).toBeGreaterThanOrEqual(0.97))
  const given = new Set(['joao', 'pedro', 'maria', 'marina', 'sofia', 'henrique'])
  const g = (a: string, b: string) => scoreNames(nameTokens(a), nameTokens(b), [], given)
  it('nome composto sem sobrenome não basta', () => {
    expect(g('João Pedro', 'João Pedro Pupo')).toBeNull()
    expect(g('João Pedro', 'João Pedro')).toBeNull()
    expect(g('Pedro Henrique Rodrigues', 'Pedro Henrique')).toBeNull()
  })
  it('sobrenome materno no meio ainda vale', () => expect(g('Sofia Fachada', 'Sofia Fachada Cesar Ribeiro')?.score).toBeGreaterThanOrEqual(0.9))
  it('Marina não é Maria', () => expect(g('Marina Rocha', 'Maria Clara Rocha')).toBeNull())
  const c = (a: string, b: string, co: string) => scoreNames(nameTokens(a), nameTokens(b), nameTokens(co), given)
  it('sobrenome da agenda contradiz o LinkedIn', () => {
    expect(c('Gabriel Moura Inteli', 'Gabriel Antunes', 'Inteli - Instituto de Tecnologia')).toBeNull()
    expect(c('Maria Clara Ferreira', 'Maria Eduarda Lins Ferreira', 'Acme')).toBeNull()
  })
  it('anotação de empresa na agenda não contradiz', () => {
    expect(c('Anna Sobral (Atlantico VC)', 'Anna Calmon Sobral', 'Atlantico')).not.toBeNull()
    expect(c('Leo (Iniciador)', 'Leonardo Ramos', 'Iniciador')?.reason).toBe('nome + empresa')
  })
})

describe('linkPeople', () => {
  it('Instagram: nome da DM idêntico ao do LinkedIn une; o @ que parece nome vira candidato', () => {
    const leo = li('Fernando Mendes', 'Acme')
    const dm = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name) VALUES ('instagram', 'dm:Fernando Mendes', 'Fernando Mendes')`).run().lastInsertRowid)
    const handle = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name, handle) VALUES ('instagram', 'fer.mendes', 'fer.mendes', 'fer.mendes')`).run().lastInsertRowid)
    const lixo = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name, handle) VALUES ('instagram', 'uibucket', 'uibucket', 'uibucket')`).run().lastInsertRowid)
    refreshStats(db)
    expect(person(dm)).toBe(leo)
    expect(candidates().some((c) => [c.a_id, c.b_id].includes(handle))).toBe(true)
    expect(person(lixo) ?? lixo).toBe(lixo)
  })

  it('une nome inequívoco e soma as estatísticas na pessoa', () => {
    const w = wa('Ana Ribeiro')
    const l = li('Ana Ribeiro', 'Nubank')
    refreshStats(db)
    expect(person(l)).toBe(w) // WhatsApp é o principal
    const s = db.prepare(`SELECT sources, company FROM contact_stats WHERE contact_id = ?`).get(w) as any
    expect(JSON.parse(s.sources).sort()).toEqual(['linkedin', 'whatsapp'])
    expect(s.company).toBe('Nubank')
    // busca pela empresa acha a pessoa do WhatsApp
    expect(db.prepare(`SELECT search FROM contact_stats WHERE contact_id = ?`).pluck().get(w)).toContain('nubank')
  })

  it('homônimo vai pra revisão, não une', () => {
    const w = wa('Pedro Santos')
    const l1 = li('Pedro Santos', 'A')
    const l2 = li('Pedro Santos', 'B')
    refreshStats(db)
    expect(person(l1)).toBe(l1)
    expect(person(l2)).toBe(l2)
    expect(candidates().filter((c) => c.a_id === w)).toHaveLength(2)
  })

  it('apelido único une logo; separar desfaz e sobrevive a refresh', () => {
    const w = wa('Gui Almeida')
    const l = li('Guilherme Almeida')
    refreshStats(db)
    expect(person(l)).toBe(w)
    decide(w, l, 'different')
    refreshStats(db)
    expect(person(l)).toBe(l)
    expect(candidates()).toEqual([])
  })

  it('homônimo: confirmar une; rejeitar volta e sobrevive a refresh', () => {
    const w = wa('Pedro Santos')
    const l = li('Pedro Santos')
    const l2 = li('Pedro Santos', 'outra empresa')
    refreshStats(db)
    expect(person(l)).toBe(l)
    decide(w, l, 'same')
    refreshStats(db)
    expect(person(l)).toBe(w)
    expect(candidates()).toEqual([]) // já tem LinkedIn: não sugere o outro homônimo
    decide(w, l, 'different')
    refreshStats(db)
    expect(person(l)).toBe(l)
    // descartado o 1º, o outro Pedro Santos volta como sugestão
    expect(candidates()).toEqual([expect.objectContaining({ a_id: w, b_id: l2 })])
  })

  it('união manual vale mesmo com a mesma fonte (dois números da mesma pessoa)', () => {
    const a = wa('João Lima', { phone: '+5511999990001' })
    const b = wa('João L', { phone: '+5511999990002' })
    refreshStats(db)
    expect(person(b)).not.toBe(person(a)) // sozinho nunca junta dois WhatsApp
    decide(a, b, 'same')
    refreshStats(db)
    expect(person(b)).toBe(person(a))
  })

  it('rejeitar desfaz até um match automático', () => {
    const w = wa('Ana Ribeiro')
    const l = li('Ana Ribeiro')
    refreshStats(db)
    expect(person(l)).toBe(w)
    decide(w, l, 'different')
    refreshStats(db)
    expect(person(l)).toBe(l)
  })

  it('nunca junta duas pessoas da mesma fonte', () => {
    const w1 = wa('Ana Ribeiro', { phone: '+5511900000001' })
    const w2 = wa('Ana Ribeiro', { phone: '+5511900000002' })
    const l = li('Ana Ribeiro')
    refreshStats(db)
    // ambíguo: dois WhatsApp batem com o mesmo LinkedIn
    expect(person(l)).toBe(l)
    expect(person(w1)).toBe(w1)
    expect(person(w2)).toBe(w2)
  })

  it('nome do perfil do WhatsApp (push) só une se idêntico', () => {
    const w = wa('Gui Almeida', { saved: false })
    const l = li('Guilherme Almeida')
    const w2 = wa('Bruno Costa', { saved: false })
    const l2 = li('Bruno Costa')
    refreshStats(db)
    expect(person(l)).toBe(l)
    expect(candidates()[0].reason).toContain('nome do perfil, não da sua agenda')
    expect(person(l2)).toBe(w2)
    void w
  })

  it('telefone igual une WhatsApp e agenda', () => {
    const w = wa('Mãe', { phone: '+5511999990000' })
    const v = vcard('Maria Souza', '+5511999990000')
    refreshStats(db)
    expect(person(v)).toBe(w)
    expect(db.prepare(`SELECT link_method FROM contact_stats WHERE contact_id = ?`).pluck().get(v)).toBe('telefone')
  })

  it('a pessoa unida usa a foto de qualquer fonte', () => {
    const w = wa('Ana Ribeiro')
    const l = li('Ana Ribeiro')
    db.prepare(`UPDATE contact SET extra_json = json_set(extra_json, '$.photo', '/x.jpg') WHERE id = ?`).run(w)
    refreshStats(db)
    expect(person(l)).toBe(w)
    expect(db.prepare(`SELECT photo_id FROM contact_stats WHERE contact_id = ?`).pluck().get(w)).toBe(w)
  })

  it('contexto: apelido + grupo da empresa vira sugestão (nunca une sozinho)', () => {
    const leo = wa('Fer')
    const others = [wa('Bruno Costa'), wa('Thomas K')]
    const g = Number(db.prepare(`INSERT INTO thread(source, source_thread_id, title, is_group, member_count) VALUES ('whatsapp', 'g1', 'Acme Dev', 1, 3)`).run().lastInsertRowid)
    for (const m of [leo, ...others]) db.prepare(`INSERT INTO thread_member(thread_id, contact_id) VALUES (?, ?)`).run(g, m)
    const l = li('Fernando Mendes', 'Acme')
    refreshStats(db) // 1ª: cria os círculos
    refreshStats(db) // 2ª: usa os círculos pra sugerir
    expect(person(l)).toBe(l)
    const c = candidates().find((x) => x.a_id === leo && x.b_id === l)
    expect(c?.reason).toBe('apelido + está no grupo “Acme Dev”')
    // sem o grupo, não sugere
    const leo2 = wa('Fer Santos')
    refreshStats(db)
    expect(candidates().some((x) => x.a_id === leo2)).toBe(false)
  })

  it('par quase certo derruba os candidatos fracos da mesma pessoa', () => {
    const exato = wa('Antonio Bastos')
    const apelido = wa('Antônio')
    const g = Number(db.prepare(`INSERT INTO thread(source, source_thread_id, title, is_group, member_count) VALUES ('whatsapp', 'g2', 'Insper', 1, 3)`).run().lastInsertRowid)
    for (const m of [exato, apelido, wa('Colega X')]) db.prepare(`INSERT INTO thread_member(thread_id, contact_id) VALUES (?, ?)`).run(g, m)
    const l = li('Antonio Bastos', 'Insper')
    refreshStats(db)
    refreshStats(db)
    expect(person(l)).toBe(exato) // sem o "Antônio" fingindo ambiguidade, une sozinho
    expect(candidates().some((c) => c.a_id === apelido)).toBe(false)
  })

  it('mesma pessoa com email pessoal e de trabalho (dois registros do Google) vira uma', () => {
    const l = li('Fernando Mendes', 'Acme')
    const work = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name, extra_json) VALUES ('google', 'fer@acme.co', 'Fernando Mendes', '{"origin":"calendar"}')`).run().lastInsertRowid)
    const home = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name, extra_json) VALUES ('google', 'fer.mendes@gmail.com', 'Fernando Mendes', '{"origin":"gmail"}')`).run().lastInsertRowid)
    refreshStats(db)
    expect(person(work)).toBe(person(l))
    expect(person(home)).toBe(person(l))
  })

  it('LinkedIn + Google da mesma pessoa não contam como dois candidatos', () => {
    const w = wa('Ana Ribeiro')
    const l = li('Ana Ribeiro', 'Nubank')
    const g = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name, extra_json) VALUES ('google', 'ana@nubank.com.br', 'Ana Ribeiro', '{"origin":"gmail"}')`).run().lastInsertRowid)
    db.prepare(`INSERT INTO contact_email VALUES (?, 'ana@nubank.com.br'), (?, 'ana@nubank.com.br')`).run(l, g)
    refreshStats(db)
    expect(person(l)).toBe(w)
    expect(person(g)).toBe(w)
  })

  it('seus outros emails (Google com o seu nome completo) são você', () => {
    wa('Fulano Dono', { self: true })
    const g = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name, extra_json) VALUES ('google', 'fulano@faculdade.edu', 'Fulano Dono', '{"origin":"gmail"}')`).run().lastInsertRowid)
    refreshStats(db)
    expect(db.prepare(`SELECT is_self FROM contact_stats WHERE contact_id = ?`).pluck().get(g)).toBe(1)
    const full = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name, extra_json) VALUES ('google', 'f@x.edu', 'Fulano da Silva Dono', '{"origin":"gmail"}')`).run().lastInsertRowid)
    const parente = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name, extra_json) VALUES ('google', 'm@x.com', 'Maria Dono', '{"origin":"gmail"}')`).run().lastInsertRowid)
    refreshStats(db)
    expect(db.prepare(`SELECT is_self FROM contact_stats WHERE contact_id = ?`).pluck().get(full)).toBe(1)
    expect(db.prepare(`SELECT is_self FROM contact_stats WHERE contact_id = ?`).pluck().get(parente)).toBe(0)
  })

  it('o dono da conta nunca é unido', () => {
    const me = wa('Fulano Dono', { self: true })
    const l = li('Fulano Dono')
    refreshStats(db)
    expect(person(l)).toBe(l)
    expect(person(me)).toBe(me)
  })

  it('pessoa unida conta uma vez no círculo da empresa e herda a camada', () => {
    const w = wa('Ana Ribeiro')
    const l = li('Ana Ribeiro', 'Nubank')
    li('Bia Costa', 'Nubank')
    const t = Number(db.prepare(`INSERT INTO thread(source, source_thread_id, is_group) VALUES ('whatsapp', 't', 0)`).run().lastInsertRowid)
    for (const d of ['out', 'in']) db.prepare(`INSERT INTO interaction(contact_id, thread_id, source, ext_id, timestamp, direction) VALUES (?, ?, 'whatsapp', ?, ?, ?)`).run(w, t, `m1${d}`, new Date().toISOString(), d)
    refreshStats(db)
    const members = db.prepare(`SELECT cm.contact_id FROM circle_member cm JOIN circle c ON c.id = cm.circle_id WHERE c.kind = 'empresa'`).pluck().all()
    expect(members.sort()).toEqual([w, l + 1].sort())
    expect(db.prepare(`SELECT tier FROM contact_stats WHERE contact_id = ?`).pluck().get(l)).toBe('proximo')
  })
})
