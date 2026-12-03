import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { openDb, type DB } from '../db'
import { buildChatStorage } from '../fixtures/whatsapp/build'
import { runImport } from '.'
import { flatText } from './telegram'

const FX = path.join(__dirname, '..', 'fixtures')
let db: DB
beforeEach(() => { db = openDb(':memory:') })
const idOf = (source: string, sourceId: string) => db.prepare(`SELECT id FROM contact WHERE source = ? AND source_id = ?`).pluck().get(source, sourceId) as number
const personOf = (id: number) => db.prepare(`SELECT COALESCE(person_id, contact_id) FROM contact_stats WHERE contact_id = ?`).pluck().get(id)
const messages = (threadKey: string) => db.prepare(`SELECT i.direction, m.body FROM interaction i JOIN thread t ON t.id = i.thread_id LEFT JOIN message_text m ON m.interaction_id = i.id WHERE t.source_thread_id = ? ORDER BY i.timestamp`).all(threadKey)

describe('telegram', () => {
  it('texto em pedaços vira um texto só', () => {
    expect(flatText(['Olha ', { type: 'link', text: 'kithapp.co' }])).toBe('Olha kithapp.co')
    expect(flatText('')).toBeNull()
  })

  it('privadas e grupos (sem canais nem avisos), com quem é você', () => {
    const r = runImport(db, 'telegram', path.join(FX, 'telegram'))
    expect(r.status).toBe('ok')
    expect(r.stats).toMatchObject({ telegram_contacts: 2, chats_1to1: 1, groups: 1, skipped_chats: 1, messages_1to1: 2, group_messages: 3 })
    expect(messages('tg:2001')).toEqual([{ direction: 'out', body: 'Bom dia, João' }, { direction: 'in', body: 'Olha kithapp.co' }])
    expect(messages('tg:3001').map((m: any) => m.direction)).toEqual(['in', 'out', 'in'])
    // quem só aparece no grupo vira contato com o nome que tinha lá
    expect(db.prepare(`SELECT display_name FROM contact WHERE source = 'telegram' AND source_id = 'user2003'`).pluck().get()).toBe('Dani Novo')
    expect(db.prepare(`SELECT member_count FROM thread WHERE source_thread_id = 'tg:3001'`).pluck().get()).toBe(3)
  })

  it('o telefone dos contatos junta com o WhatsApp', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kith-tg-'))
    buildChatStorage(path.join(dir, 'ChatStorage.sqlite'))
    runImport(db, 'whatsapp', path.join(dir, 'ChatStorage.sqlite'), { dataDir: dir })
    runImport(db, 'telegram', path.join(FX, 'telegram/result.json'))
    expect(personOf(idOf('telegram', 'user2001'))).toBe(personOf(idOf('whatsapp', '5511987654321@s.whatsapp.net')))
  })
})

describe('messenger', () => {
  it('pacote do Facebook e conversas criptografadas, com acento consertado', () => {
    const r = runImport(db, 'messenger', path.join(FX, 'messenger'))
    expect(r.status).toBe('ok')
    expect(r.stats).toMatchObject({ friends: 2, chats_1to1: 2, groups: 1, messages_1to1: 4, group_messages: 2 })
    // a apagada fica de fora; o "Ã£" vira "ã"
    expect(messages('fb:joaosilva_123')).toEqual([{ direction: 'out', body: 'Não esquece o almoço' }, { direction: 'in', body: 'Beleza' }])
    expect(messages('fb:e2ee:ana-lima')).toEqual([{ direction: 'in', body: 'Chegou o contrato?' }, { direction: 'out', body: 'Chegou, assino hoje' }])
    expect(db.prepare(`SELECT title, is_group, member_count FROM thread WHERE source_thread_id = 'fb:viagem_456'`).get()).toEqual({ title: 'Viagem', is_group: 1, member_count: 3 })
    // a mesma Ana do grupo e da conversa criptografada é um contato só; você não vira contato
    expect(db.prepare(`SELECT count(*) FROM contact WHERE source = 'messenger' AND source_id = 'Ana Lima'`).pluck().get()).toBe(1)
    expect(db.prepare(`SELECT count(*) FROM contact WHERE source = 'messenger' AND source_id = 'Você Mesmo'`).pluck().get()).toBe(0)
    expect(JSON.parse(db.prepare(`SELECT extra_json FROM contact WHERE source = 'messenger' AND source_id = 'Paula Amiga'`).pluck().get() as string)).toMatchObject({ facebook_friend: true })
  })
})
