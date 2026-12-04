import { beforeEach, describe, expect, it } from 'vitest'
import { openDb, refreshStats, type DB } from '../../db'
import { loadMessages, toUiTurns } from './agent'
import { companyPeople, getPerson, mergePeople, pathTo, resolvePerson, runTool, searchPeople } from './tools'

let db: DB
let seq = 0
function li(name: string, company: string, position: string, out = false, url?: string) {
  const id = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name, company, position, connected_on, profile_url) VALUES ('linkedin', ?, ?, ?, ?, '2024-01-01', ?)`).run(`u${++seq}`, name, company, position, url ?? null).lastInsertRowid)
  if (out) for (const d of ['out', 'in']) db.prepare(`INSERT INTO interaction(contact_id, thread_id, source, ext_id, timestamp, direction) VALUES (?, NULL, 'linkedin', ?, ?, ?)`).run(id, `m${seq}${d}`, new Date().toISOString(), d)
  return id
}

beforeEach(() => { db = openDb(':memory:'); seq = 0 })

describe('ferramentas do chat', () => {
  it('busca, dossiê, caminho e empresa', () => {
    const ceo = li('Carla Souza', 'Acme Pagamentos', 'CEO')
    const amigo = li('Bruno Lima', 'Acme Pagamentos', 'Engineer', true)
    li('Duda Reis', 'Outra Coisa', 'Analyst')
    refreshStats(db)

    const s = searchPeople(db, { query: 'carla' })
    expect(s.people.map((p) => p.id)).toEqual([ceo])
    expect(s.people[0].link).toBe(`/contacts/${ceo}`)
    expect(searchPeople(db, { company: 'Acme Pagamentos' }).people.map((p) => p.id).sort()).toEqual([ceo, amigo].sort())
    expect(searchPeople(db, { company: 'Inexistente SA' }).total).toBe(0)

    const p = getPerson(db, { id: ceo }) as { name: string; channels: { channel: string }[] }
    expect(p.name).toBe('Carla Souza')
    expect(p.channels[0].channel).toBe('LinkedIn')
    expect(JSON.stringify(p)).not.toMatch(/@|\+55/) // sem email/telefone

    const path = pathTo(db, { id: ceo }) as { direct: boolean; introducers: { id: number; how: string }[] }
    expect(path.direct).toBe(false)
    expect(path.introducers[0]).toMatchObject({ id: amigo, how: 'trabalha lá' })
    expect((pathTo(db, { id: amigo }) as { direct: boolean }).direct).toBe(true)

    const co = companyPeople(db, { company: 'acme pagamentos' })
    expect(co.people.length).toBe(2)
  })

  it('reconhece por LinkedIn, email e nome', () => {
    const id = li('Fernando Mendes', 'Foo', 'Partner', false, 'https://www.linkedin.com/in/fermendes')
    const e = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name) VALUES ('google', 'fer@foo.com', 'Fer F')`).run().lastInsertRowid)
    db.prepare(`INSERT INTO contact_email(contact_id, email) VALUES (?, 'fer@foo.com')`).run(e)
    refreshStats(db)
    expect(resolvePerson(db, { text: 'https://linkedin.com/in/fermendes/?x=1' })).toMatchObject({ matched_by: 'url do LinkedIn', in_network: true, people: [{ id }] })
    expect(resolvePerson(db, { text: 'fer@foo.com' })).toMatchObject({ matched_by: 'email', in_network: true })
    const miss = resolvePerson(db, { text: 'outro@foo.com' }) as { in_network: boolean; same_email_domain: unknown[] }
    expect(miss.in_network).toBe(false)
    expect(miss.same_email_domain.length).toBe(1)
    expect(resolvePerson(db, { text: 'Fernando Mendes' })).toMatchObject({ matched_by: 'nome', in_network: true })
    expect(() => runTool(db, 'get_person', { id: 'x' })).toThrow()
  })

  it('histórico vira turnos da tela (ferramentas dentro da resposta)', () => {
    const chat = Number(db.prepare(`INSERT INTO chat(title, created_at, updated_at) VALUES ('t', 'x', 'x')`).run().lastInsertRowid)
    const add = (role: string, content: unknown) => db.prepare(`INSERT INTO chat_message(chat_id, role, content_json, created_at) VALUES (?, ?, ?, 'x')`).run(chat, role, JSON.stringify(content))
    add('user', [{ type: 'text', text: 'quem é a carla?' }])
    add('assistant', [{ type: 'text', text: 'Vou ver.' }, { type: 'tool_use', id: 't1', name: 'resolve_person', input: { text: 'carla' } }])
    add('user', [{ type: 'tool_result', tool_use_id: 't1', content: '{}' }])
    add('assistant', [{ type: 'text', text: 'Não achei.' }])
    const turns = toUiTurns(db, loadMessages(db, chat))
    expect(turns).toHaveLength(2)
    expect(turns[1]).toMatchObject({ role: 'assistant', parts: [{ kind: 'text', text: 'Vou ver.' }, { kind: 'tool', label: 'Reconhecendo a pessoa', detail: 'carla' }, { kind: 'text', text: 'Não achei.' }] })
  })
})

describe('juntar pessoas pelo chat', () => {
  it('junta dois cadastros da mesma pessoa e desfaz', () => {
    const leo = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name) VALUES ('whatsapp', '5511999990000@s.whatsapp.net', 'Leo')`).run().lastInsertRowid)
    const fischel = li('Leonardo Fischel', 'Nora', 'Founder')
    refreshStats(db)
    const person = (id: number) => db.prepare(`SELECT COALESCE(person_id, contact_id) FROM contact_stats WHERE contact_id = ?`).pluck().get(id)
    expect(person(leo)).not.toBe(person(fischel))
    expect(mergePeople(db, { a: leo, b: fischel })).toMatchObject({ merged: true })
    expect(person(leo)).toBe(person(fischel))
    expect(mergePeople(db, { a: leo, b: fischel })).toMatchObject({ already: true })
    expect(mergePeople(db, { a: leo, b: fischel, separate: true })).toMatchObject({ separated: true })
    expect(person(leo)).not.toBe(person(fischel))
    expect(mergePeople(db, { a: leo, b: 999999 })).toMatchObject({ error: 'pessoa 999999 não existe' })
  })
})
