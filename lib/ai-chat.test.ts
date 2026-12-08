import { describe, expect, it } from 'vitest'
import { AI_URL, ERROR_MARK, parseChat, parseSession, rosterForAi, streamAnswer } from './ai-chat'
import { ManualNetworkError } from './manual-network'

const data = {
  version: 1, exportedAt: '2026-12-08T00:00:00Z',
  people: [{
    id: 7, name: 'Ana', linkedinUrl: null, company: 'Acme', role: 'CFO', experience: null, networkSize: null, capitalAccess: 'Fundos',
    closeness: 'Próximo', sectors: ['Agro'], circles: [], relationshipTypes: [], notes: 'investe em agtech', nextContactAt: null, lastContactAt: '2026-11-01',
    interactions: [{ date: '2026-10-01', note: 'café' }, { date: '2026-11-01', note: 'falou de rodada' }],
  }],
}

async function read(stream: ReadableStream<Uint8Array>) {
  return await new Response(stream).text()
}

/** fetch falso que devolve um SSE no formato do OpenAI Chat Completions. */
function fakeFetch(chunks: string[], seen?: { url?: string; init?: RequestInit }, status = 200): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    if (seen) Object.assign(seen, { url, init })
    if (status !== 200) return new Response(JSON.stringify({ error: { message: 'quota' } }), { status })
    const body = chunks.join('')
    // corta no meio de linhas para testar o buffer
    const parts = body.match(/[\s\S]{1,7}/g) ?? []
    return new Response(new ReadableStream({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close() } }), { status: 200 })
  }) as unknown as typeof fetch
}
const delta = (content: string, finish: string | null = null) => `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish }] })}\n\n`

describe('parseChat', () => {
  it('aceita conversa alternada que termina no usuário', () => {
    expect(parseChat({ messages: [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'olá' }, { role: 'user', content: 'quem?' }] })).toHaveLength(3)
  })
  it('recusa ordem errada, vazio e papel inventado', () => {
    expect(() => parseChat({ messages: [] })).toThrow(ManualNetworkError)
    expect(() => parseChat({ messages: [{ role: 'assistant', content: 'x' }] })).toThrow(/ordem/)
    expect(() => parseChat({ messages: [{ role: 'system', content: 'x' }] })).toThrow(/ordem/)
    expect(() => parseChat({ messages: [{ role: 'user', content: '  ' }] })).toThrow(/vazia/)
    expect(() => parseChat({ messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }] })).toThrow(/última/)
  })
})

describe('rosterForAi', () => {
  it('uma linha por pessoa, sem campo vazio, histórico mais recente primeiro', () => {
    const row = JSON.parse(rosterForAi(data))
    expect(row).toMatchObject({ id: 7, nome: 'Ana', empresa: 'Acme', setores: ['Agro'], historico: ['2026-11-01: falou de rodada', '2026-10-01: café'] })
    expect(row).not.toHaveProperty('grupos')
    expect(row).not.toHaveProperty('linkedinUrl')
  })
})

describe('streamAnswer', () => {
  const ask = [{ role: 'user' as const, content: 'quem?' }]

  it('repassa o texto, ignora o raciocínio e manda chave, sessão e fichas', async () => {
    const seen: { url?: string; init?: RequestInit } = {}
    const sse = [
      `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: 'pensando...' } }] })}\n\n`,
      delta('Fale com '), delta('[Ana](#p:7).', 'stop'), 'data: [DONE]\n\n',
    ]
    const text = await new Response(streamAnswer(data, ask, 'sess-12345678', { apiKey: 'k', fetch: fakeFetch(sse, seen) })).text()
    expect(text).toBe('Fale com [Ana](#p:7).')
    expect(seen.url).toBe(AI_URL)
    const headers = seen.init!.headers as Record<string, string>
    expect(headers).toMatchObject({ authorization: 'Bearer k', 'x-opencode-session': 'sess-12345678', 'user-agent': 'kith-chat/1.0' })
    const body = JSON.parse(String(seen.init!.body))
    expect(body).toMatchObject({ model: 'deepseek-v4.1-flash', stream: true })
    expect(body.messages[1].content).toContain('"nome":"Ana"')
    expect(body.messages.at(-1)).toEqual(ask[0])
  })

  it('sem chave, chave recusada e limite viram mensagem no fim do stream', async () => {
    const read = (s: ReadableStream<Uint8Array>) => new Response(s).text()
    const prev = process.env.OPENCODE_API_KEY
    delete process.env.OPENCODE_API_KEY
    expect(await read(streamAnswer(data, ask, 's', { fetch: fakeFetch([]) }))).toBe(`${ERROR_MARK}O chat precisa da chave do OpenCode: configure OPENCODE_API_KEY no .env.local ou na Vercel.`)
    if (prev !== undefined) process.env.OPENCODE_API_KEY = prev
    expect(await read(streamAnswer(data, ask, 's', { apiKey: 'k', fetch: fakeFetch([], undefined, 401) }))).toMatch(/recusou a chave/)
    expect(await read(streamAnswer(data, ask, 's', { apiKey: 'k', fetch: fakeFetch([], undefined, 429) }))).toMatch(/Limite de uso/)
    expect(await read(streamAnswer(data, ask, 's', { apiKey: 'k', fetch: fakeFetch([delta('', 'content_filter')]) }))).toContain(ERROR_MARK)
  })

  it('rede vazia responde sem chamar a IA', async () => {
    const never = (async () => { throw new Error('não devia chamar') }) as unknown as typeof fetch
    expect(await new Response(streamAnswer({ ...data, people: [] }, ask, 's', { apiKey: 'k', fetch: never })).text()).toMatch(/vazia/)
  })

  it('sessão: aceita id seguro, troca o resto por um novo', () => {
    expect(parseSession('abc-1234_XY')).toBe('abc-1234_XY')
    expect(parseSession('../../etc')).toMatch(/^[0-9a-f-]{36}$/)
    expect(parseSession(undefined)).toMatch(/^[0-9a-f-]{36}$/)
  })
})
