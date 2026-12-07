import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { openDb, refreshStats, type DB } from '../db'
import { manualMapModel } from './manual-map'
import {
  MANUAL_NETWORK_LIMITS,
  ManualNetworkError,
  addInteraction,
  createPerson,
  listInteractions,
  listPeople,
  normalizeLinkedinProfileUrl,
  parsePersonId,
  readJsonObject,
  runManualNetwork,
  updatePerson,
} from './manual-network'

let db: DB

function catchErr(fn: () => unknown): ManualNetworkError {
  try {
    fn()
  } catch (error) {
    if (error instanceof ManualNetworkError) return error
    throw error
  }
  throw new Error('esperava erro')
}

beforeEach(() => {
  db = openDb(':memory:')
})

describe('validação', () => {
  const bad = [
    'https://www.linkedin.com/company/acme',
    'https://www.linkedin.com/school/usp',
    'https://www.linkedin.com/sales/lead/1',
    'https://www.linkedin.com/pub/ana/1/2/3',
    'https://www.linkedin.com/mwlite/in/ana',
    'https://evil.example/in/ana',
    'https://linkedin.com.evil.example/in/ana',
    'https://user:pw@linkedin.com/in/ana',
    'https://linkedin.com:444/in/ana',
    'ftp://linkedin.com/in/ana',
    'javascript:alert(1)',
    'https://linkedin.com/in/',
    'https://linkedin.com/in/ana/extra',
    'https://linkedin.com/in/ana%2Fextra',
    'https://linkedin.com/in/ana silva',
    'not a url',
    '',
  ]
  const good: Array<[string, string]> = [
    ['https://www.linkedin.com/in/ana-silva', 'https://www.linkedin.com/in/ana-silva'],
    ['http://linkedin.com/in/ana-silva/', 'https://www.linkedin.com/in/ana-silva'],
    ['https://br.linkedin.com/in/Ana-Silva?trk=1#about', 'https://www.linkedin.com/in/ana-silva'],
    ['HTTPS://WWW.LINKEDIN.COM/IN/ana_silva', 'https://www.linkedin.com/in/ana_silva'],
    ['linkedin.com/in/ana_silva', 'https://www.linkedin.com/in/ana_silva'],
    ['//www.linkedin.com/in/ana_silva', 'https://www.linkedin.com/in/ana_silva'],
    ['https://www.linkedin.com/in/jo%C3%A3o-silva', 'https://www.linkedin.com/in/joão-silva'],
    ['https://uk.linkedin.com/in/ana', 'https://www.linkedin.com/in/ana'],
    ['https://www.linkedin.com/in/jose\u0301', 'https://www.linkedin.com/in/josé'],
  ]

  it('normaliza perfil /in/ para https://www.linkedin.com e rejeita o resto', () => {
    expect(good.map(([url]) => [url, normalizeLinkedinProfileUrl(url)])).toEqual(good)
    expect(bad.map((url) => [url, normalizeLinkedinProfileUrl(url)])).toEqual(bad.map((url) => [url, null]))
  })

  it('não consulta a rede', () => {
    const original = globalThis.fetch
    let calls = 0
    globalThis.fetch = (() => {
      calls += 1
      return Promise.reject(new Error('fetch'))
    }) as typeof fetch
    try {
      expect(normalizeLinkedinProfileUrl('https://br.linkedin.com/in/Ana/?x=1')).toBe('https://www.linkedin.com/in/ana')
      expect(normalizeLinkedinProfileUrl('https://evil.example/in/ana')).toBeNull()
      createPerson(db, { name: 'Ana', linkedinUrl: 'https://linkedin.com/in/ana' })
      expect(catchErr(() => createPerson(db, { name: 'Bia', linkedinUrl: 'https://linkedin.com/company/acme' })).status).toBe(400)
      expect(calls).toBe(0)
    } finally {
      globalThis.fetch = original
    }
  })

  it('cadastro só com nome continua visível no mapa, sem setor', () => {
    const created = createPerson(db, { name: 'Lia' })
    const people = listPeople(db)
    expect(people).toEqual([expect.objectContaining({
      id: created.id, name: 'Lia', sectors: [], circles: [], relationshipTypes: [], closeness: null, company: null, role: null,
    })])
    const model = manualMapModel(people)
    expect(model.people[created.id]).toMatchObject({ name: 'Lia', tier: 'periferia' })
    expect(model.direct).toEqual([created.id])
  })

  it('exige nome só na criação e limita texto livre', () => {
    expect(catchErr(() => createPerson(db, {})).message).toBe('informe o nome')
    expect(catchErr(() => createPerson(db, { name: '   ' })).message).toBe('informe o nome')
    expect(catchErr(() => createPerson(db, { name: 1 })).message).toBe('nome inválido')
    expect(catchErr(() => createPerson(db, { name: 'a'.repeat(MANUAL_NETWORK_LIMITS.name + 1) })).message)
      .toBe(`nome aceita no máximo ${MANUAL_NETWORK_LIMITS.name} caracteres`)
    expect(createPerson(db, { name: 'a'.repeat(MANUAL_NETWORK_LIMITS.name) }).name).toHaveLength(MANUAL_NETWORK_LIMITS.name)

    const created = createPerson(db, { name: 'Ana' })
    expect(catchErr(() => updatePerson(db, created.id, { experience: 'x'.repeat(MANUAL_NETWORK_LIMITS.experience + 1) })).status).toBe(400)
    expect(listPeople(db)[0].experience).toBeNull()
    expect(catchErr(() => createPerson(db, { name: 'Bia', company: 1 })).message).toBe('empresa inválida')
    expect(catchErr(() => createPerson(db, { name: 'Bia', sectors: 'vc' })).message).toBe('setores deve ser uma lista')
    expect(catchErr(() => createPerson(db, { name: 'Bia', circles: [1] })).message).toBe('círculos deve conter só texto')
    expect(catchErr(() => createPerson(db, { name: 'Bia', relationshipTypes: Array(MANUAL_NETWORK_LIMITS.tags + 1).fill('a') })).message)
      .toBe(`no máximo ${MANUAL_NETWORK_LIMITS.tags} itens em tipos de relação`)
  })

  it('normaliza listas e trata ausente como null ou vazio', () => {
    const person = createPerson(db, {
      name: '  Ana  ',
      company: '   ',
      sectors: ['São Paulo', 'são paulo', '  ', 'VC'],
      circles: [],
    })
    expect(person).toEqual({
      id: person.id,
      name: 'Ana',
      linkedinUrl: null,
      company: null,
      role: null,
      experience: null,
      networkSize: null,
      capitalAccess: null,
      closeness: null,
      sectors: ['São Paulo', 'VC'],
      circles: [],
      relationshipTypes: [],
      notes: null,
      nextContactAt: null,
      lastContactAt: null,
    })
    expect(catchErr(() => createPerson(db, null)).message).toBe('JSON inválido')
    expect(catchErr(() => createPerson(db, [])).message).toBe('JSON inválido')
    expect(catchErr(() => updatePerson(db, person.id, { name: '  ' })).message).toBe('informe o nome')
    expect(listPeople(db)[0].name).toBe('Ana')
  })

  it('aceita classificação em texto livre, cada campo sozinho', () => {
    const person = createPerson(db, {
      name: 'Ana',
      experience: '  operou fundo por 10 anos\nantes foi founder  ',
      networkSize: 'entre 2 mil e 5 mil',
    })
    expect(person.experience).toBe('operou fundo por 10 anos\nantes foi founder')
    expect(person.networkSize).toBe('entre 2 mil e 5 mil')
    expect(person.closeness).toBeNull()
    expect(person.sectors).toEqual([])
    const updated = updatePerson(db, person.id, { capitalAccess: 'cheque anjo ocasional', relationshipTypes: ['LP', 'lp', 'advisor'] })
    expect(updated.networkSize).toBe('entre 2 mil e 5 mil')
    expect(updated.capitalAccess).toBe('cheque anjo ocasional')
    expect(updated.relationshipTypes).toEqual(['LP', 'advisor'])
    expect(updated.closeness).toBeNull()
    expect(updated.company).toBeNull()
  })

  it('valida datas e ignora campo desconhecido', () => {
    const person = createPerson(db, { name: 'Ana', apelido: 'Aninha', nextContactAt: '2026-12-01' })
    expect(person.nextContactAt).toBe('2026-12-01')
    expect('apelido' in person).toBe(false)
    expect(updatePerson(db, person.id, { nextContactAt: null }).nextContactAt).toBeNull()
    expect(catchErr(() => updatePerson(db, person.id, { nextContactAt: '2024-02-31' })).message).toBe('próximo contato inválido (use AAAA-MM-DD)')
    expect(listPeople(db)[0].nextContactAt).toBeNull()
    for (const date of ['2024-02-31', '2024-13-01', '2023-02-29', '01/02/2024', '2024-1-01', '2024-01-01T00:00:00Z']) {
      expect(catchErr(() => addInteraction(db, person.id, { date, note: 'oi' })).message).toBe('data inválida (use AAAA-MM-DD)')
    }
    expect(addInteraction(db, person.id, { date: '2024-02-29', note: '  ano bissexto  ' })).toMatchObject({ date: '2024-02-29', note: 'ano bissexto' })
    expect(catchErr(() => addInteraction(db, person.id, { note: 'oi' })).message).toBe('informe a data')
    expect(catchErr(() => addInteraction(db, person.id, { date: '2024-01-01' })).message).toBe('informe a nota')
    expect(catchErr(() => addInteraction(db, person.id, { date: '2024-01-01', note: '   ' })).message).toBe('informe a nota')
  })

  it('id e JSON inválidos', async () => {
    expect(parsePersonId('12')).toBe(12)
    expect(catchErr(() => parsePersonId('0')).message).toBe('id inválido')
    expect(catchErr(() => parsePersonId('01')).message).toBe('id inválido')
    expect(catchErr(() => parsePersonId('1.2')).message).toBe('id inválido')
    expect(catchErr(() => parsePersonId('1e2')).message).toBe('id inválido')
    const ok = await readJsonObject(new Request('http://kith.local/api/network/people', {
      method: 'POST',
      body: JSON.stringify({ name: 'Ana' }),
      headers: { 'content-type': 'application/json' },
    }))
    expect(ok).toEqual({ name: 'Ana' })
    await expect(readJsonObject(new Request('http://kith.local/', { method: 'POST', body: '[]' }))).rejects.toMatchObject({ message: 'JSON inválido', status: 400 })
    await expect(readJsonObject(new Request('http://kith.local/', { method: 'POST', body: '{' }))).rejects.toMatchObject({ message: 'JSON inválido', status: 400 })
    const res = await runManualNetwork(() => { throw new ManualNetworkError('já existe uma pessoa com esse LinkedIn', 409) })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'já existe uma pessoa com esse LinkedIn' })
    await expect(runManualNetwork(() => { throw new Error('boom') })).rejects.toThrow('boom')
  })
})

describe('persistência', () => {
  it('grava, reabre e deriva lastContactAt da data manual mais recente', () => {
    const before = createPerson(db, {
      name: 'Ana',
      company: 'Acme',
      role: 'Partner',
      experience: 'dez anos',
      networkSize: 'grande',
      capitalAccess: 'alto',
      closeness: 'perto',
      sectors: ['VC'],
      circles: ['turma'],
      relationshipTypes: ['LP'],
      notes: 'oi',
      nextContactAt: '2026-01-15',
      linkedinUrl: 'https://linkedin.com/in/ana',
    })
    expect(before.linkedinUrl).toBe('https://www.linkedin.com/in/ana')
    expect(before.lastContactAt).toBeNull()
    addInteraction(db, before.id, { date: '2024-01-10', note: 'a' })
    addInteraction(db, before.id, { date: '2024-05-01', note: 'b' })
    const third = addInteraction(db, before.id, { date: '2024-03-01', note: 'c' })
    const sameDay = addInteraction(db, before.id, { date: '2024-05-01', note: 'd' })
    const after = updatePerson(db, before.id, { role: 'GP' })
    expect(after).toEqual({ ...before, role: 'GP', lastContactAt: '2024-05-01' })
    expect(listInteractions(db, before.id).map((item) => item.note)).toEqual(['d', 'b', 'c', 'a'])
    expect(listInteractions(db, before.id)[0].id).toBe(sameDay.id)
    expect(listInteractions(db, before.id)[2].id).toBe(third.id)
    expect(updatePerson(db, before.id, {}).role).toBe('GP')
    expect(updatePerson(db, before.id, { notes: null, sectors: [] })).toMatchObject({ notes: null, sectors: [], company: 'Acme' })
  })

  it('ordena pessoas pelo nome e mantém o arquivo depois de reabrir', () => {
    createPerson(db, { name: 'bruno' })
    createPerson(db, { name: 'Ana' })
    expect(listPeople(db).map((person) => person.name)).toEqual(['Ana', 'bruno'])

    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kith-manual-network-')), 'kith.db')
    const db1 = openDb(file)
    const person = createPerson(db1, { name: 'Ana', sectors: ['São Paulo', 'são paulo', 'VC'], notes: 'linha\ndois' })
    addInteraction(db1, person.id, { date: '2024-07-01', note: 'café' })
    db1.close()
    const db2 = openDb(file)
    expect(listPeople(db2)).toEqual([{ ...person, lastContactAt: '2024-07-01', sectors: ['São Paulo', 'VC'] }])
    expect(listInteractions(db2, person.id)).toEqual([{ id: expect.any(Number), date: '2024-07-01', note: 'café' }])
    expect(db2.pragma('user_version', { simple: true })).toBe(8)
    db2.close()
  })

  it('pessoa e interação inexistentes', () => {
    expect(catchErr(() => updatePerson(db, 9, { name: 'Ana' })).status).toBe(404)
    expect(catchErr(() => addInteraction(db, 9, { date: '2024-01-01', note: 'x' })).status).toBe(404)
    expect(catchErr(() => listInteractions(db, 9)).message).toBe('pessoa não encontrada')
    expect(db.prepare(`SELECT count(*) FROM manual_network_person`).pluck().get()).toBe(0)
    expect(db.prepare(`SELECT count(*) FROM manual_network_interaction`).pluck().get()).toBe(0)
  })
})

describe('duplicata', () => {
  it('colapsa URLs equivalentes e recusa a segunda pessoa', () => {
    const ana = createPerson(db, { name: 'Ana', linkedinUrl: 'https://linkedin.com/in/jose\u0301' })
    expect(ana.linkedinUrl).toBe('https://www.linkedin.com/in/josé')
    const error = catchErr(() => createPerson(db, { name: 'Bia', linkedinUrl: 'http://br.linkedin.com/in/José/?x=1' }))
    expect(error.status).toBe(409)
    expect(error.message).toBe('já existe uma pessoa com esse LinkedIn')
    expect(listPeople(db).map((person) => person.name)).toEqual(['Ana'])
    expect(() => db.prepare(`
      INSERT INTO manual_network_person (
        name, linkedin_url, sectors_json, circles_json, relationship_types_json, created_at, updated_at
      ) VALUES ('Bia', 'https://www.linkedin.com/in/josé', '[]', '[]', '[]', 'x', 'x')
    `).run()).toThrow(/linkedin_url|UNIQUE/i)
  })

  it('permite vários sem URL, a própria pessoa regrava a sua, e liberar permite reuso', () => {
    const ana = createPerson(db, { name: 'Ana', linkedinUrl: 'https://www.linkedin.com/in/ana', company: 'Velha' })
    const bia = createPerson(db, { name: 'Bia' })
    createPerson(db, { name: 'Caio', linkedinUrl: null })
    createPerson(db, { name: 'Duda', linkedinUrl: '   ' })
    expect(listPeople(db)).toHaveLength(4)

    const conflict = catchErr(() => updatePerson(db, bia.id, { company: 'Nova', linkedinUrl: 'https://linkedin.com/in/ana/' }))
    expect(conflict.status).toBe(409)
    expect(listPeople(db).find((person) => person.id === bia.id)).toMatchObject({ company: null, linkedinUrl: null })

    expect(updatePerson(db, ana.id, { linkedinUrl: 'http://UK.linkedin.com/in/Ana', company: 'Acme' })).toMatchObject({
      linkedinUrl: 'https://www.linkedin.com/in/ana',
      company: 'Acme',
    })
    updatePerson(db, ana.id, { linkedinUrl: null })
    expect(updatePerson(db, bia.id, { linkedinUrl: 'https://www.linkedin.com/in/ana' }).linkedinUrl).toBe('https://www.linkedin.com/in/ana')
  })
})

describe('compatibilidade', () => {
  it('não mistura com contato nem interação importados, e o refresh não apaga a rede manual', () => {
    const contactId = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name) VALUES ('whatsapp', 'a@s.whatsapp.net', 'Ana')`).run().lastInsertRowid)
    db.prepare(`INSERT INTO interaction(contact_id, source, ext_id, timestamp, direction) VALUES (?, 'whatsapp', 'm1', '2020-06-01T15:00:00.000Z', 'out')`).run(contactId)
    const person = createPerson(db, { name: 'Ana' })
    expect(person.lastContactAt).toBeNull()
    expect(listInteractions(db, person.id)).toEqual([])
    addInteraction(db, person.id, { date: '2024-05-01', note: 'café' })
    refreshStats(db)
    expect(db.prepare(`SELECT display_name FROM contact WHERE id = ?`).pluck().get(contactId)).toBe('Ana')
    expect(db.prepare(`SELECT timestamp FROM interaction`).pluck().get()).toBe('2020-06-01T15:00:00.000Z')
    expect(db.prepare(`SELECT count(*) FROM interaction`).pluck().get()).toBe(1)
    expect(listPeople(db).map((item) => item.lastContactAt)).toEqual(['2024-05-01'])
    expect(listInteractions(db, person.id)).toEqual([{ id: expect.any(Number), date: '2024-05-01', note: 'café' }])
    expect(() => db.prepare(`INSERT INTO manual_network_interaction(person_id, "date", note, created_at) VALUES (999, '2024-01-01', 'x', 't')`).run()).toThrow()
  })

  it('banco v8 sem as tabelas novas as ganha sem apagar contato nem correção', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kith-manual-network-')), 'kith.db')
    const created = openDb(file)
    created.prepare(`INSERT INTO contact(source, source_id, display_name) VALUES ('vcard', '1', 'Ana')`).run()
    created.prepare(`INSERT INTO company_label(key, sector) VALUES ('acme', 'tech')`).run()
    created.exec(`DROP TABLE manual_network_interaction; DROP TABLE manual_network_person;`)
    created.exec(`PRAGMA user_version = 8`)
    created.close()

    const reopened = openDb(file)
    expect(reopened.prepare(`SELECT display_name FROM contact`).pluck().get()).toBe('Ana')
    expect(reopened.prepare(`SELECT sector FROM company_label WHERE key = 'acme'`).pluck().get()).toBe('tech')
    expect(reopened.prepare(`SELECT count(*) FROM manual_network_person`).pluck().get()).toBe(0)
    expect(reopened.pragma('user_version', { simple: true })).toBe(8)
    const person = createPerson(reopened, { name: 'Bia', closeness: 'perto' })
    expect(person.closeness).toBe('perto')
    expect(reopened.prepare(`SELECT display_name FROM contact`).pluck().get()).toBe('Ana')
    expect(reopened.prepare(`SELECT count(*) FROM company_label`).pluck().get()).toBe(1)
    reopened.close()
  })
})
