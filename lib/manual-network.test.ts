import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Db } from './db'
import { buildMapGraph, DEFAULT_OPTIONS } from './map-graph'
import { manualMapModel, manualProModel } from './manual-map'
import { buildProGraph } from './pro-graph'
import {
  MANUAL_NETWORK_LIMITS,
  ManualNetworkError,
  addInteraction,
  createPerson,
  createTag,
  deleteTag,
  exportNetwork,
  getPerson,
  listInteractions,
  listPeople,
  listTags,
  normalizeLinkedinProfileUrl,
  parsePersonId,
  readJsonObject,
  runManualNetwork,
  updatePerson,
} from './manual-network'
import { Unauthorized } from './session'
import { testDb } from './test-db'

const session = vi.hoisted(() => ({ ok: true }))
vi.mock('./session', async (orig) => {
  const real = await orig<typeof import('./session')>()
  return { ...real, requireSession: async () => { if (!session.ok) throw new real.Unauthorized() } }
})

let db: Db & { pg: { query: (t: string) => Promise<{ rows: unknown[] }> } }

async function catchErr(fn: () => unknown): Promise<ManualNetworkError> {
  try {
    await fn()
  } catch (error) {
    if (error instanceof ManualNetworkError) return error
    throw error
  }
  throw new Error('esperava erro')
}

const count = async (table: string) => Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`))[0].n)

beforeEach(async () => {
  db = await testDb()
  session.ok = true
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
    ['https://www.linkedin.com/in/josé', 'https://www.linkedin.com/in/josé'],
  ]

  it('normaliza perfil /in/ para https://www.linkedin.com e rejeita o resto', () => {
    expect(good.map(([url]) => [url, normalizeLinkedinProfileUrl(url)])).toEqual(good)
    expect(bad.map((url) => [url, normalizeLinkedinProfileUrl(url)])).toEqual(bad.map((url) => [url, null]))
  })

  it('não consulta a rede', async () => {
    const original = globalThis.fetch
    let calls = 0
    globalThis.fetch = (() => {
      calls += 1
      return Promise.reject(new Error('fetch'))
    }) as typeof fetch
    try {
      expect(normalizeLinkedinProfileUrl('https://br.linkedin.com/in/Ana/?x=1')).toBe('https://www.linkedin.com/in/ana')
      expect(normalizeLinkedinProfileUrl('https://evil.example/in/ana')).toBeNull()
      await createPerson(db, { name: 'Ana', linkedinUrl: 'https://linkedin.com/in/ana' })
      expect((await catchErr(() => createPerson(db, { name: 'Bia', linkedinUrl: 'https://linkedin.com/company/acme' }))).status).toBe(400)
      expect(calls).toBe(0)
    } finally {
      globalThis.fetch = original
    }
  })

  it('cadastro só com nome continua visível no mapa, sem setor', async () => {
    const created = await createPerson(db, { name: 'Lia' })
    const people = await listPeople(db)
    expect(people).toEqual([expect.objectContaining({
      id: created.id, name: 'Lia', sectors: [], circles: [], relationshipTypes: [], closeness: null, company: null, role: null,
    })])
    const model = manualMapModel(people)
    expect(model.people[created.id]).toMatchObject({ name: 'Lia', tier: 'periferia' })
    expect(model.direct).toEqual([created.id])
  })

  it('exige nome só na criação e limita texto livre', async () => {
    expect((await catchErr(() => createPerson(db, {}))).message).toBe('informe o nome')
    expect((await catchErr(() => createPerson(db, { name: '   ' }))).message).toBe('informe o nome')
    expect((await catchErr(() => createPerson(db, { name: 1 }))).message).toBe('nome inválido')
    expect((await catchErr(() => createPerson(db, { name: 'a'.repeat(MANUAL_NETWORK_LIMITS.name + 1) }))).message)
      .toBe(`nome aceita no máximo ${MANUAL_NETWORK_LIMITS.name} caracteres`)
    expect((await createPerson(db, { name: 'a'.repeat(MANUAL_NETWORK_LIMITS.name) })).name).toHaveLength(MANUAL_NETWORK_LIMITS.name)

    const created = await createPerson(db, { name: 'Ana' })
    expect((await catchErr(() => updatePerson(db, created.id, { experience: 'x'.repeat(MANUAL_NETWORK_LIMITS.experience + 1) }))).status).toBe(400)
    expect((await getPerson(db, created.id))?.experience).toBeNull()
    expect((await catchErr(() => createPerson(db, { name: 'Bia', company: 1 }))).message).toBe('empresa inválida')
    expect((await catchErr(() => createPerson(db, { name: 'Bia', sectors: 'vc' }))).message).toBe('setores deve ser uma lista')
    expect((await catchErr(() => createPerson(db, { name: 'Bia', circles: [1] }))).message).toBe('círculos deve conter só texto')
    expect((await catchErr(() => createPerson(db, { name: 'Bia', relationshipTypes: Array(MANUAL_NETWORK_LIMITS.tags + 1).fill('a') }))).message)
      .toBe(`no máximo ${MANUAL_NETWORK_LIMITS.tags} itens em tipos de relação`)
  })

  it('normaliza listas e trata ausente como null ou vazio', async () => {
    const person = await createPerson(db, {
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
    expect((await catchErr(() => createPerson(db, null))).message).toBe('JSON inválido')
    expect((await catchErr(() => createPerson(db, []))).message).toBe('JSON inválido')
    expect((await catchErr(() => updatePerson(db, person.id, { name: '  ' }))).message).toBe('informe o nome')
    expect((await listPeople(db))[0].name).toBe('Ana')
  })

  it('aceita classificação em texto livre, cada campo sozinho', async () => {
    const person = await createPerson(db, {
      name: 'Ana',
      experience: '  operou fundo por 10 anos\nantes foi founder  ',
      networkSize: 'entre 2 mil e 5 mil',
    })
    expect(person.experience).toBe('operou fundo por 10 anos\nantes foi founder')
    expect(person.networkSize).toBe('entre 2 mil e 5 mil')
    expect(person.closeness).toBeNull()
    expect(person.sectors).toEqual([])
    const updated = await updatePerson(db, person.id, { capitalAccess: 'cheque anjo ocasional', relationshipTypes: ['LP', 'lp', 'advisor'] })
    expect(updated.networkSize).toBe('entre 2 mil e 5 mil')
    expect(updated.capitalAccess).toBe('cheque anjo ocasional')
    expect(updated.relationshipTypes).toEqual(['LP', 'advisor'])
    expect(updated.closeness).toBeNull()
    expect(updated.company).toBeNull()
  })

  it('valida datas e ignora campo desconhecido', async () => {
    const person = await createPerson(db, { name: 'Ana', apelido: 'Aninha', nextContactAt: '2026-12-01' })
    expect(person.nextContactAt).toBe('2026-12-01')
    expect('apelido' in person).toBe(false)
    expect((await updatePerson(db, person.id, { nextContactAt: null })).nextContactAt).toBeNull()
    expect((await catchErr(() => updatePerson(db, person.id, { nextContactAt: '2024-02-31' }))).message).toBe('próximo contato inválido (use AAAA-MM-DD)')
    expect((await listPeople(db))[0].nextContactAt).toBeNull()
    for (const date of ['2024-02-31', '2024-13-01', '2023-02-29', '01/02/2024', '2024-1-01', '2024-01-01T00:00:00Z']) {
      expect((await catchErr(() => addInteraction(db, person.id, { date, note: 'oi' }))).message).toBe('data inválida (use AAAA-MM-DD)')
    }
    expect(await addInteraction(db, person.id, { date: '2024-02-29', note: '  ano bissexto  ' })).toMatchObject({ date: '2024-02-29', note: 'ano bissexto' })
    expect((await catchErr(() => addInteraction(db, person.id, { note: 'oi' }))).message).toBe('informe a data')
    expect((await catchErr(() => addInteraction(db, person.id, { date: '2024-01-01' }))).message).toBe('informe a nota')
    expect((await catchErr(() => addInteraction(db, person.id, { date: '2024-01-01', note: '   ' }))).message).toBe('informe a nota')
  })

  it('id e JSON inválidos', async () => {
    expect(parsePersonId('12')).toBe(12)
    expect((await catchErr(() => parsePersonId('0'))).message).toBe('id inválido')
    expect((await catchErr(() => parsePersonId('01'))).message).toBe('id inválido')
    expect((await catchErr(() => parsePersonId('1.2'))).message).toBe('id inválido')
    expect((await catchErr(() => parsePersonId('1e2'))).message).toBe('id inválido')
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

  it('sem sessão a rota responde 401 e não roda', async () => {
    session.ok = false
    let ran = false
    const res = await runManualNetwork(() => { ran = true; return Response.json({}) })
    expect(res.status).toBe(401)
    expect(ran).toBe(false)
    expect(new Unauthorized().status).toBe(401)
  })
})

describe('persistência', () => {
  it('grava, relê e deriva lastContactAt da data manual mais recente', async () => {
    const before = await createPerson(db, {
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
    await addInteraction(db, before.id, { date: '2024-01-10', note: 'a' })
    await addInteraction(db, before.id, { date: '2024-05-01', note: 'b' })
    const third = await addInteraction(db, before.id, { date: '2024-03-01', note: 'c' })
    const sameDay = await addInteraction(db, before.id, { date: '2024-05-01', note: 'd' })
    const after = await updatePerson(db, before.id, { role: 'GP' })
    expect(after).toEqual({ ...before, role: 'GP', lastContactAt: '2024-05-01' })
    const list = await listInteractions(db, before.id)
    expect(list.map((item) => item.note)).toEqual(['d', 'b', 'c', 'a'])
    expect(list[0].id).toBe(sameDay.id)
    expect(list[2].id).toBe(third.id)
    expect((await updatePerson(db, before.id, {})).role).toBe('GP')
    expect(await updatePerson(db, before.id, { notes: null, sectors: [] })).toMatchObject({ notes: null, sectors: [], company: 'Acme' })
  })

  it('ordena pessoas pelo nome sem diferenciar maiúscula', async () => {
    await createPerson(db, { name: 'bruno' })
    await createPerson(db, { name: 'Ana' })
    await createPerson(db, { name: 'Carla' })
    expect((await listPeople(db)).map((person) => person.name)).toEqual(['Ana', 'bruno', 'Carla'])
  })

  it('pessoa e interação inexistentes', async () => {
    expect((await catchErr(() => updatePerson(db, 9, { name: 'Ana' }))).status).toBe(404)
    expect((await catchErr(() => addInteraction(db, 9, { date: '2024-01-01', note: 'x' }))).status).toBe(404)
    expect((await catchErr(() => listInteractions(db, 9))).message).toBe('pessoa não encontrada')
    expect(await getPerson(db, 9)).toBeNull()
    expect(await count('person')).toBe(0)
    expect(await count('interaction')).toBe(0)
  })

  it('apagar a pessoa leva as anotações junto, e anotação sem pessoa é recusada', async () => {
    const ana = await createPerson(db, { name: 'Ana' })
    await addInteraction(db, ana.id, { date: '2024-01-01', note: 'x' })
    await db.query(`DELETE FROM person WHERE id = $1`, [ana.id])
    expect(await count('interaction')).toBe(0)
    await expect(db.query(`INSERT INTO interaction (person_id, "date", note) VALUES (999, '2024-01-01', 'x')`)).rejects.toThrow()
  })

  it('o schema liga RLS nas tabelas (a API REST do Supabase não lê nada)', async () => {
    await listPeople(db)
    const rows = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('person', 'interaction', 'tag') ORDER BY relname`,
    )
    expect(rows).toEqual([{ relname: 'interaction', relrowsecurity: true }, { relname: 'person', relrowsecurity: true }, { relname: 'tag', relrowsecurity: true }])
  })

  it('backup leva todas as fichas com as anotações', async () => {
    const ana = await createPerson(db, { name: 'Ana', sectors: ['VC'] })
    await createPerson(db, { name: 'Bia' })
    await addInteraction(db, ana.id, { date: '2024-07-01', note: 'café' })
    const data = await exportNetwork(db)
    expect(data.version).toBe(1)
    expect(data.people.map((p) => [p.name, p.interactions])).toEqual([
      ['Ana', [{ date: '2024-07-01', note: 'café' }]],
      ['Bia', []],
    ])
  })
})

describe('duplicata', () => {
  it('colapsa URLs equivalentes e recusa a segunda pessoa', async () => {
    const ana = await createPerson(db, { name: 'Ana', linkedinUrl: 'https://linkedin.com/in/josé' })
    expect(ana.linkedinUrl).toBe('https://www.linkedin.com/in/josé')
    const error = await catchErr(() => createPerson(db, { name: 'Bia', linkedinUrl: 'http://br.linkedin.com/in/José/?x=1' }))
    expect(error.status).toBe(409)
    expect(error.message).toBe('já existe uma pessoa com esse LinkedIn')
    expect((await listPeople(db)).map((person) => person.name)).toEqual(['Ana'])
    await expect(db.query(`INSERT INTO person (name, linkedin_url) VALUES ('Bia', 'https://www.linkedin.com/in/josé')`)).rejects.toThrow(/linkedin|unique/i)
  })

  it('permite vários sem URL, a própria pessoa regrava a sua, e liberar permite reuso', async () => {
    const ana = await createPerson(db, { name: 'Ana', linkedinUrl: 'https://www.linkedin.com/in/ana', company: 'Velha' })
    const bia = await createPerson(db, { name: 'Bia' })
    await createPerson(db, { name: 'Caio', linkedinUrl: null })
    await createPerson(db, { name: 'Duda', linkedinUrl: '   ' })
    expect(await listPeople(db)).toHaveLength(4)

    const conflict = await catchErr(() => updatePerson(db, bia.id, { company: 'Nova', linkedinUrl: 'https://linkedin.com/in/ana/' }))
    expect(conflict.status).toBe(409)
    expect(await getPerson(db, bia.id)).toMatchObject({ company: null, linkedinUrl: null })

    expect(await updatePerson(db, ana.id, { linkedinUrl: 'http://UK.linkedin.com/in/Ana', company: 'Acme' })).toMatchObject({
      linkedinUrl: 'https://www.linkedin.com/in/ana',
      company: 'Acme',
    })
    await updatePerson(db, ana.id, { linkedinUrl: null })
    expect((await updatePerson(db, bia.id, { linkedinUrl: 'https://www.linkedin.com/in/ana' })).linkedinUrl).toBe('https://www.linkedin.com/in/ana')
  })

  it('corrida: o índice único do banco também barra, com a mesma mensagem', async () => {
    const [a, b] = await Promise.allSettled([
      createPerson(db, { name: 'Ana', linkedinUrl: 'https://linkedin.com/in/x' }),
      createPerson(db, { name: 'Bia', linkedinUrl: 'https://linkedin.com/in/x' }),
    ])
    const statuses = [a, b].map((r) => (r.status === 'fulfilled' ? 'ok' : (r.reason as ManualNetworkError).status))
    expect(statuses.sort()).toEqual([409, 'ok'])
  })
})

describe('grupos e setores avulsos', () => {
  it('cria vazio, lista e não duplica (sem ligar pra acento e maiúscula)', async () => {
    expect(await createTag(db, { kind: 'circle', name: '  Corrida de domingo ' })).toEqual({ kind: 'circle', name: 'Corrida de domingo', created: true })
    expect(await createTag(db, { kind: 'circle', name: 'corrida de DOMINGO' })).toMatchObject({ name: 'Corrida de domingo', created: false })
    await createTag(db, { kind: 'sector', name: 'Agronegócio' })
    expect(await listTags(db)).toEqual({ circles: ['Corrida de domingo'], sectors: ['Agronegócio'] })
  })

  it('o que já está numa ficha não vira avulso', async () => {
    await createPerson(db, { name: 'Ana', circles: ['Amigos'], sectors: ['Saúde'] })
    expect(await createTag(db, { kind: 'circle', name: 'amigos' })).toMatchObject({ name: 'Amigos', created: false })
    expect(await createTag(db, { kind: 'sector', name: 'saude' })).toMatchObject({ name: 'Saúde', created: false })
    expect(await listTags(db)).toEqual({ circles: [], sectors: [] })
  })

  it('grupo e setor com o mesmo nome são coisas diferentes; valida o corpo', async () => {
    await createTag(db, { kind: 'circle', name: 'Legal' })
    expect(await createTag(db, { kind: 'sector', name: 'Legal' })).toMatchObject({ created: true })
    expect((await catchErr(() => createTag(db, { kind: 'outro', name: 'x' }))).status).toBe(400)
    expect((await catchErr(() => createTag(db, { kind: 'circle', name: '   ' }))).status).toBe(400)
    expect((await catchErr(() => createTag(db, { kind: 'circle', name: 'x'.repeat(MANUAL_NETWORK_LIMITS.tag + 1) }))).status).toBe(400)
  })

  it('remove só o que está vazio', async () => {
    await createTag(db, { kind: 'circle', name: 'Vazio' })
    await createTag(db, { kind: 'circle', name: 'Cheio' })
    await createPerson(db, { name: 'Ana', circles: ['Cheio'] })
    expect((await catchErr(() => deleteTag(db, { kind: 'circle', name: 'Cheio' }))).status).toBe(409)
    await deleteTag(db, { kind: 'circle', name: 'vazio' })
    expect((await listTags(db)).circles).toEqual(['Cheio'])
  })

  it('vão no backup', async () => {
    await createTag(db, { kind: 'sector', name: 'Agronegócio' })
    expect((await exportNetwork(db)).tags).toEqual({ circles: [], sectors: ['Agronegócio'] })
  })

  it('aparecem no mapa mesmo vazios, nos dois modos, e somem do mapa quando removidos', async () => {
    const tags = { circles: ['Corrida de domingo'], sectors: ['Agronegócio'] }
    const people = await listPeople(db)
    const model = manualMapModel(people, Date.now(), tags)
    expect(model.circles.map((c) => [c.name, c.size])).toEqual([['Corrida de domingo', 0]])
    const pro = manualProModel(people, tags)
    expect(pro.sectors.map((s) => [s.label, s.companies.length])).toEqual([['Agronegócio', 0]])
    // com gente: o grupo e o setor continuam únicos
    await createPerson(db, { name: 'Ana', circles: ['corrida de domingo'], sectors: ['agronegocio'], company: 'Acme' })
    const withAna = await listPeople(db)
    expect(manualMapModel(withAna, Date.now(), tags).circles).toHaveLength(1)
    expect(manualProModel(withAna, tags).sectors).toHaveLength(1)
  })

  it('desenham no grafo, sem quebrar o layout', () => {
    const tags = { circles: ['Vazio'], sectors: ['Setor vazio'] }
    const social = buildMapGraph(manualMapModel([], Date.now(), tags), DEFAULT_OPTIONS)
    const sec = social.nodes.find((n) => n.type === 'section' && (n.data as { label?: string }).label === 'Vazio')!
    expect(sec).toBeTruthy()
    expect((sec.data as { caption: string | null }).caption).toMatch(/vazio/)
    expect(Number.isFinite(sec.width) && Number.isFinite(sec.height)).toBe(true)
    for (const lens of ['proximo', 'conhecido', 'todos'] as const) {
      const g = buildProGraph(manualProModel([], tags), manualMapModel([], Date.now(), tags), { ...DEFAULT_OPTIONS, lens })
      const s = g.nodes.find((n) => n.type === 'section' && (n.data as { sectorKey?: string }).sectorKey === 'm:setor-vazio')!
      expect(s).toBeTruthy()
      expect(Number.isFinite(s.position.x) && Number.isFinite(s.height)).toBe(true)
    }
  })
})
