import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { openDb, type DB } from '../../db'
import { runImport } from '..'
import { parseMeetings, parseParties } from './parse'

const FX = path.join(__dirname, '..', '..', 'fixtures')
const search = fs.readFileSync(path.join(FX, 'granola/search.txt'), 'utf8')
const get = fs.readFileSync(path.join(FX, 'granola/get.txt'), 'utf8')

describe('granola: participantes', () => {
  it('lê nome e email nos formatos que o Granola usa', () => {
    expect(parseParties('João Silva (Acme) João Silva (joao@acme.com), Bia Rocha - Acme Vendas (bia@acme.com), carla@y.com')).toEqual([
      { email: 'joao@acme.com', name: 'João Silva' },
      { email: 'bia@acme.com', name: 'Bia Rocha' },
      { email: 'carla@y.com', name: null },
    ])
  })
  it('sem repetir email e com o email em minúsculas', () => {
    expect(parseParties('Ana (ANA@X.com), ana@x.com')).toEqual([{ email: 'ana@x.com', name: 'Ana' }])
  })
})

describe('granola: busca e leitura', () => {
  it('a busca traz as reuniões (sem as futuras), a paginação e quem é você', () => {
    const page = parseMeetings(search)
    expect(page).toMatchObject({ userEmail: 'voce@kith.test', hasMore: true, nextCursor: 'c-1234' })
    expect(page.meetings.map((m) => m.id)).toEqual(['not_aaa111', 'not_bbb222', 'not_ccc333', 'not_ddd444'])
    const [acme, cafe, solta, allHands] = page.meetings
    expect(acme).toMatchObject({ title: 'Parceria Acme & Kith', at: '2026-12-02T17:00:00.000Z', url: 'https://notes.granola.ai/d/not_aaa111?utm_source=mcp', headers: ['Contexto da Acme', 'Próximos passos'] })
    // o organizador vem primeiro
    expect(acme.participants.map((p) => p.email)).toEqual(['voce@kith.test', 'joao@acme.com', 'bia@acme.com', 'sala-3@resource.calendar.google.com'])
    // o organizador sem nome ganha o nome que aparecer na lista
    expect(cafe.participants[0]).toEqual({ email: 'bia@acme.com', name: 'Bia' })
    expect(solta.participants).toEqual([])
    expect(allHands.total).toBe(40)
  })
  it('a leitura traz o resumo, sem as entidades de XML', () => {
    const [m] = parseMeetings(get).meetings
    expect(m.summary).toContain('5 vendedores > piloto em janeiro')
    expect(m.summary?.startsWith('### Contexto da Acme')).toBe(true)
    expect(parseMeetings(get).userEmail).toBe('voce@kith.test')
  })
})

describe('granola: importação', () => {
  let db: DB
  let file: string
  beforeEach(() => {
    db = openDb(':memory:')
    file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kith-granola-')), 'snapshot.json')
    const page = parseMeetings(search)
    fs.writeFileSync(file, JSON.stringify({ user_email: page.userEmail, meetings: page.meetings }))
  })

  it('cada participante vira contato e cada reunião, uma interação com cada um', () => {
    const r = runImport(db, 'granola', file)
    expect(r.status).toBe('ok')
    // Acme (João e Bia) e café (Bia); a anotação solta não tem convidados; o all hands é grande demais
    expect(r.stats).toMatchObject({ meetings: 2, meetings_without_people: 1, meetings_too_big: 1, interactions: 3, contacts: 2 })
    const rows = db.prepare(`SELECT source_id, display_name, extra_json FROM contact WHERE source = 'granola' ORDER BY source_id`).all() as { source_id: string; display_name: string; extra_json: string }[]
    // você, a sala de reunião e o all hands ficam de fora
    expect(rows.map((c) => [c.source_id, c.display_name])).toEqual([['bia@acme.com', 'Bia Rocha'], ['joao@acme.com', 'João Silva']])
    // a última reunião de cada um fica no contato (a Bia esteve nas duas)
    expect(JSON.parse(rows[0].extra_json).last_meeting).toMatchObject({ id: 'not_aaa111', title: 'Parceria Acme & Kith' })
    const bia = db.prepare(`SELECT ext_id, direction, timestamp FROM interaction WHERE source = 'granola' AND ext_id LIKE '%bia@acme.com' ORDER BY timestamp`).all()
    expect(bia).toEqual([
      { ext_id: 'meet:not_bbb222:bia@acme.com', direction: 'out', timestamp: '2026-11-20T13:00:00.000Z' },
      { ext_id: 'meet:not_aaa111:bia@acme.com', direction: 'out', timestamp: '2026-12-02T17:00:00.000Z' },
    ])
  })

  it('reimportar não duplica', () => {
    runImport(db, 'granola', file)
    runImport(db, 'granola', file)
    expect(db.prepare(`SELECT count(*) FROM interaction WHERE source = 'granola'`).pluck().get()).toBe(3)
    expect(db.prepare(`SELECT count(*) FROM contact WHERE source = 'granola'`).pluck().get()).toBe(2)
  })

  it('junta com quem já está na agenda pelo email, e reunião conta como encontro', () => {
    runImport(db, 'vcard', path.join(FX, 'vcard/contacts.vcf'), { dataDir: path.dirname(file) })
    runImport(db, 'granola', file)
    const vcardJoao = db.prepare(`SELECT id FROM contact WHERE source = 'vcard' AND source_id = 'uid-joao'`).pluck().get() as number
    const granolaJoao = db.prepare(`SELECT id FROM contact WHERE source = 'granola' AND source_id = 'joao@acme.com'`).pluck().get() as number
    const personOf = (id: number) => db.prepare(`SELECT COALESCE(person_id, contact_id) FROM contact_stats WHERE contact_id = ?`).pluck().get(id)
    expect(personOf(granolaJoao)).toBe(personOf(vcardJoao))
    expect(db.prepare(`SELECT tier FROM contact_stats WHERE contact_id = ?`).pluck().get(personOf(vcardJoao))).toBe('proximo')
  })
})
