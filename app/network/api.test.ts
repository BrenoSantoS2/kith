import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, addInteraction, createPerson, listPeople, parsePerson } from './api'

const person = {
  id: 4,
  name: 'Ana',
  linkedinUrl: 'https://www.linkedin.com/in/ana',
  company: null,
  role: null,
  experience: null,
  networkSize: null,
  capitalAccess: null,
  closeness: null,
  sectors: ['Saúde'],
  circles: [],
  relationshipTypes: [],
  notes: null,
  nextContactAt: null,
  lastContactAt: null,
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

afterEach(() => { vi.unstubAllGlobals() })

describe('cliente HTTP da rede', () => {
  it('lê pessoas e trata campo ausente como vazio', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { people: [person] })))
    await expect(listPeople()).resolves.toEqual([person])
    expect(parsePerson({ id: 1, name: 'Lia' })).toMatchObject({ company: null, sectors: [], lastContactAt: null })
    expect(parsePerson({ id: '1', name: 'Lia' })).toBeNull()
  })

  it('mostra o erro do servidor e recusa corpo estranho', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(500, { error: 'banco ocupado' })))
    await expect(listPeople()).rejects.toThrow(ApiError)
    await expect(listPeople()).rejects.toThrow('banco ocupado')
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { people: [{ id: 1 }] })))
    await expect(listPeople()).rejects.toThrow('Resposta inesperada da rede.')
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 502 })))
    await expect(listPeople()).rejects.toThrow('Não deu pra concluir.')
  })

  it('grava pessoa e anotação só na API, sem chamar o LinkedIn', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && url.endsWith('/interactions')) return json(201, { interaction: { id: 9, date: '2026-12-07', note: 'café' } })
      return json(201, { person })
    })
    vi.stubGlobal('fetch', fetchMock)
    await createPerson({ name: 'Ana', linkedinUrl: 'https://www.linkedin.com/in/ana' })
    await addInteraction(4, { date: '2026-12-07', note: 'café' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual(['/api/network/people', '/api/network/people/4/interactions'])
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ name: 'Ana', linkedinUrl: 'https://www.linkedin.com/in/ana' })
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({ date: '2026-12-07', note: 'café' })
    await expect(createPerson({ linkedinUrl: 'https://www.linkedin.com/in/ana' })).rejects.toThrow('O nome é obrigatório.')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
