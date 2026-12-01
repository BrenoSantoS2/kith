import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { openDb, type DB } from '../../db'
import { setSetting } from '../settings'
import { loadMessages, runChat, toUiTurns, type ChatEvent } from './agent'
import { attachSize, historyAttachSize, MAX_CHAT_ATTACH, parseAttachments, toBlocks } from './attachments'

// 1×1 de cada formato, só os bytes que importam pra conferência do tipo
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4830000000049454e44ae426082', 'hex').toString('base64')
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n').toString('base64')

describe('anexos do chat', () => {
  it('aceita imagem, PDF e texto e confere o tipo pelos bytes', () => {
    const files = parseAttachments([
      { name: 'print.png', kind: 'image', data: PNG },
      { name: 'lista.pdf', kind: 'pdf', data: PDF },
      { name: 'convidados.csv', kind: 'text', data: 'nome\nAna Souza' },
    ])
    expect(files.map((f) => f.kind)).toEqual(['image', 'pdf', 'text'])
    expect(toBlocks(files)).toMatchObject([
      { type: 'image', source: { type: 'base64', media_type: 'image/png' } },
      { type: 'document', title: 'lista.pdf', source: { type: 'base64', media_type: 'application/pdf' } },
      { type: 'document', title: 'convidados.csv', source: { type: 'text', media_type: 'text/plain', data: 'nome\nAna Souza' } },
    ])
  })

  it('recusa o que não é o que diz ser, tipo desconhecido e arquivo demais', () => {
    expect(() => parseAttachments([{ name: 'x.png', kind: 'image', data: PDF }])).toThrow(/não parece uma imagem/)
    expect(() => parseAttachments([{ name: 'x.pdf', kind: 'pdf', data: PNG }])).toThrow(/não parece um PDF/)
    expect(() => parseAttachments([{ name: 'x.xlsx', kind: 'sheet', data: 'abc' }])).toThrow(/não dá/)
    expect(() => parseAttachments([{ name: 'x.png', kind: 'image', data: 'não é base64!' }])).toThrow(/corrompido/)
    expect(() => parseAttachments(Array.from({ length: 11 }, () => ({ name: 'a.txt', kind: 'text', data: 'a' })))).toThrow(/até 10/)
  })

  it('corta texto enorme com aviso', () => {
    const [f] = parseAttachments([{ name: 'big.txt', kind: 'text', data: 'a'.repeat(200_000) }])
    expect(f.data.length).toBeLessThan(151_000)
    expect(f.data).toMatch(/arquivo cortado/)
  })
})

// conversa de verdade contra uma API falsa (o SDK lê ANTHROPIC_BASE_URL): confere o que vai pra API e o que volta pra tela
describe('pergunta com anexos', () => {
  let server: http.Server
  let bodies: { messages: { role: string; content: { type: string }[] }[] }[] = []
  let db: DB

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let raw = ''
      req.on('data', (c) => { raw += c })
      req.on('end', () => {
        bodies.push(JSON.parse(raw))
        const ev = [
          { type: 'message_start', message: { id: 'm1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } },
          { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
          { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Você conhece a Ana.' } },
          { type: 'content_block_stop', index: 0 },
          { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
          { type: 'message_stop' },
        ]
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.end(ev.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''))
      })
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => { server.close(); delete process.env.ANTHROPIC_BASE_URL })
  beforeEach(() => { bodies = []; db = openDb(':memory:'); setSetting(db, 'anthropic_api_key', 'sk-ant-teste') })

  it('manda os arquivos antes da pergunta e a tela mostra os anexos', async () => {
    const files = parseAttachments([{ name: 'print.png', kind: 'image', data: PNG }, { name: 'convidados.csv', kind: 'text', data: 'nome\nAna Souza' }])
    const events: ChatEvent[] = []
    await runChat(db, null, 'Quem dessa lista eu conheço?', (e) => events.push(e), undefined, 'rapido', files)
    expect(events.find((e) => e.t === 'error')).toBeUndefined()
    const chatId = (events.find((e) => e.t === 'chat') as { id: number }).id
    expect(bodies[0].messages[0].content.map((b) => b.type)).toEqual(['image', 'document', 'text'])

    const turns = toUiTurns(db, loadMessages(db, chatId), chatId)
    expect(turns[0]).toEqual({
      role: 'user', text: 'Quem dessa lista eu conheço?',
      files: [{ name: 'imagem', kind: 'image', src: `/api/chat/${chatId}/file?n=0&b=0` }, { name: 'convidados.csv', kind: 'text' }],
    })
  })

  it('só arquivo, sem texto: o título da conversa vira o nome do arquivo', async () => {
    const events: ChatEvent[] = []
    await runChat(db, null, '', (e) => events.push(e), undefined, 'rapido', parseAttachments([{ name: 'lista.pdf', kind: 'pdf', data: PDF }]))
    expect(events.find((e) => e.t === 'chat')).toMatchObject({ title: 'lista.pdf' })
    expect(bodies[0].messages[0].content.map((b) => b.type)).toEqual(['document'])
  })

  it('conversa cheia de anexos: recusa sem chamar a API', async () => {
    const big = parseAttachments([{ name: 'a.txt', kind: 'text', data: 'a'.repeat(140_000) }])
    const events: ChatEvent[] = []
    await runChat(db, null, 'oi', (e) => events.push(e), undefined, 'rapido', big)
    const chatId = (events.find((e) => e.t === 'chat') as { id: number }).id
    // enche a conversa até o teto, direto no banco
    const filler = 'A'.repeat(MAX_CHAT_ATTACH - historyAttachSize(loadMessages(db, chatId)) - 10)
    db.prepare(`INSERT INTO chat_message(chat_id, role, content_json, created_at) VALUES (?, 'user', ?, '')`).run(chatId, JSON.stringify([{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: filler } }]))
    expect(historyAttachSize(loadMessages(db, chatId)) + attachSize(big)).toBeGreaterThan(MAX_CHAT_ATTACH)
    const calls = bodies.length
    const again: ChatEvent[] = []
    await runChat(db, chatId, 'e agora?', (e) => again.push(e), undefined, 'rapido', big)
    expect(again.find((e) => e.t === 'error')).toMatchObject({ message: expect.stringMatching(/anexos demais/) })
    expect(bodies.length).toBe(calls)
  })
})
