import { afterEach, describe, expect, it, vi } from 'vitest'
import { listMeetings, meetingFromFathom, meetingFromFireflies, ProviderError } from './providers'

// Respostas no formato documentado (docs.fireflies.ai, developers.fathom.ai), com dados inventados.
afterEach(() => vi.unstubAllGlobals())
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('fireflies', () => {
  it('participantes do convite e da lista solta, sem repetir, com o nome quando tiver', () => {
    const m = meetingFromFireflies({
      id: 'T1', title: 'Parceria', date: Date.parse('2026-11-10T14:00:00Z'), organizer_email: 'Voce@Kith.test',
      participants: ['joao@acme.com, bia@acme.com', 'voce@kith.test'], transcript_url: 'https://app.fireflies.ai/view/T1',
      meeting_attendees: [{ displayName: 'João Silva', email: 'joao@acme.com' }, { name: 'Sala 3', email: null }],
    })
    expect(m).toMatchObject({ id: 'T1', title: 'Parceria', at: '2026-11-10T14:00:00.000Z', url: 'https://app.fireflies.ai/view/T1' })
    expect(m!.participants).toEqual([{ email: 'voce@kith.test', name: null }, { email: 'joao@acme.com', name: 'João Silva' }, { email: 'bia@acme.com', name: null }])
  })

  it('pagina de 50 em 50 e descobre quem é você', async () => {
    const page = (n: number, from: number) => Array.from({ length: n }, (_, i) => ({ id: `T${from + i}`, title: 't', date: Date.parse('2026-11-01T00:00:00Z') + i, participants: ['a@b.com'] }))
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const { query, variables } = JSON.parse(String(init.body))
      calls.push(variables?.skip ?? 'user')
      if (query.includes('user {')) return json({ data: { user: { email: 'Voce@Kith.test' } } })
      return json({ data: { transcripts: variables.skip === 0 ? page(50, 0) : page(7, 50) } })
    }))
    const r = await listMeetings('fireflies', 'k', null)
    expect(r.userEmail).toBe('voce@kith.test')
    expect(r.meetings).toHaveLength(57)
    expect(calls).toEqual(['user', 0, 50])
  })

  it('chave errada vira erro claro', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ errors: [{ message: 'Invalid API key', extensions: { code: 'auth_failed' } }] })))
    await expect(listMeetings('fireflies', 'errada', null)).rejects.toMatchObject({ code: 'bad_key' })
  })
})

describe('fathom', () => {
  it('convidados do calendário e quem gravou', () => {
    const m = meetingFromFathom({
      recording_id: 123, title: 'Call', meeting_title: 'Parceria Acme', share_url: 'https://fathom.video/share/x', recording_start_time: '2026-11-12T15:00:00Z',
      calendar_invitees: [{ name: 'João Silva', email: 'joao@acme.com' }, { name: 'Você', email: 'voce@kith.test' }],
      recorded_by: { name: 'Você', email: 'voce@kith.test' },
    })
    expect(m).toMatchObject({ id: '123', title: 'Parceria Acme', at: '2026-11-12T15:00:00.000Z', url: 'https://fathom.video/share/x' })
    expect(m!.participants.map((p) => p.email)).toEqual(['voce@kith.test', 'joao@acme.com'])
  })

  it('segue o cursor e espera quando bate no limite', async () => {
    let n = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      n++
      if (n === 2) return new Response('', { status: 429, headers: { 'retry-after': '0' } })
      const cursor = new URL(url).searchParams.get('cursor')
      const item = (id: number) => ({ recording_id: id, title: 't', created_at: '2026-11-01T00:00:00Z', recorded_by: { email: 'voce@kith.test' }, calendar_invitees: [{ email: 'a@b.com' }] })
      return cursor ? json({ items: [item(3)], next_cursor: null }) : json({ items: [item(1), item(2)], next_cursor: 'c1' })
    }))
    const r = await listMeetings('fathom', 'k', null)
    expect(r.meetings.map((m) => m.id)).toEqual(['1', '2', '3'])
    expect(r.userEmail).toBe('voce@kith.test')
  })

  it('chave recusada', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ message: 'unauthorized' }, 401)))
    await expect(listMeetings('fathom', 'x', null)).rejects.toBeInstanceOf(ProviderError)
  })
})
