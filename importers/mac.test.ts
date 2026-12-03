import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { openDb, type DB } from '../db'
import { attributed, buildCalendarDb, buildCallHistory, buildChatDb, buildEnvelopeIndex } from '../fixtures/mac/build'
import { buildChatStorage } from '../fixtures/whatsapp/build'
import { runImport } from '.'
import { bodyFromAttributed } from './imessage'
import { handleOf, macTime } from './shared/mac'

let db: DB
let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kith-mac-test-'))
  db = openDb(':memory:')
})
const personOf = (id: number) => db.prepare(`SELECT COALESCE(person_id, contact_id) FROM contact_stats WHERE contact_id = ?`).pluck().get(id)
const idOf = (source: string, sourceId: string) => db.prepare(`SELECT id FROM contact WHERE source = ? AND source_id = ?`).pluck().get(source, sourceId) as number

describe('mac: ajudantes', () => {
  it('datas da Apple em segundos e em nanossegundos', () => {
    expect(macTime(0)).toBeNull()
    expect(macTime(815_000_000)).toBe('2026-10-29T20:53:20.000Z')
    expect(macTime(815_000_000 * 1e9)).toBe('2026-10-29T20:53:20.000Z')
  })
  it('telefone ou email, com prefixo, BLOB ou lixo', () => {
    expect(handleOf('mailto:Ana@X.com')).toEqual({ kind: 'email', id: 'ana@x.com' })
    expect(handleOf(Buffer.from('+55 (11) 98765-4321'))).toEqual({ kind: 'phone', id: '+5511987654321' })
    expect(handleOf('28282')).toBeNull()
    expect(handleOf('Desconhecido')).toBeNull()
  })
  it('lê o texto do attributedBody (curto e longo)', () => {
    expect(bodyFromAttributed(attributed('Oi!'))).toBe('Oi!')
    const long = 'á'.repeat(200)
    expect(bodyFromAttributed(attributed(long))).toBe(long)
    expect(bodyFromAttributed(Buffer.from('nada aqui'))).toBeNull()
  })
})

describe('imessage', () => {
  it('conversas privadas e de grupo, sem reações nem avisos', () => {
    const file = path.join(dir, 'chat.db')
    buildChatDb(file)
    const r = runImport(db, 'imessage', file)
    expect(r.status).toBe('ok')
    // o código curto (28282) não vira contato nem conversa
    expect(r.stats).toMatchObject({ chats_1to1: 2, groups: 1, messages_1to1: 4, group_messages: 2, skipped_reactions: 1, skipped_system_messages: 1, contacts: 3, threads: 3 })
    const joao = idOf('imessage', '+5511987654321')
    const texts = db.prepare(`SELECT i.direction, m.body FROM interaction i LEFT JOIN message_text m ON m.interaction_id = i.id WHERE i.contact_id = ? AND i.thread_id = (SELECT id FROM thread WHERE source_thread_id = 'iMessage;-;+5511987654321') ORDER BY i.timestamp`).all(joao)
    // o texto que só existia no attributedBody vem; a foto sem legenda fica sem texto
    expect(texts).toEqual([{ direction: 'out', body: 'Oi João, tudo bem?' }, { direction: 'in', body: 'Tudo ótimo! Bora almoçar sexta?' }, { direction: 'in', body: null }])
    const grupo = db.prepare(`SELECT title, is_group, member_count FROM thread WHERE source_thread_id = 'iMessage;+;chat123'`).get()
    expect(grupo).toEqual({ title: 'Viagem', is_group: 1, member_count: 3 })
    expect(idOf('imessage', 'ana@exemplo.com')).toBeTruthy()
  })

  it('o telefone junta com o mesmo João do WhatsApp', () => {
    buildChatStorage(path.join(dir, 'ChatStorage.sqlite'))
    runImport(db, 'whatsapp', path.join(dir, 'ChatStorage.sqlite'), { dataDir: dir })
    buildChatDb(path.join(dir, 'chat.db'))
    runImport(db, 'imessage', path.join(dir, 'chat.db'))
    expect(personOf(idOf('imessage', '+5511987654321'))).toBe(personOf(idOf('whatsapp', '5511987654321@s.whatsapp.net')))
  })

  it('reimportar não duplica', () => {
    buildChatDb(path.join(dir, 'chat.db'))
    runImport(db, 'imessage', path.join(dir, 'chat.db'))
    runImport(db, 'imessage', path.join(dir, 'chat.db'))
    expect(db.prepare(`SELECT count(*) FROM interaction WHERE source = 'imessage'`).pluck().get()).toBe(6)
  })

  it('Mensagens vazio: explica como ligar o iMessage', () => {
    const file = path.join(dir, 'vazio.db')
    buildChatDb(file)
    const d = new (require('better-sqlite3'))(file)
    d.exec('DELETE FROM chat_handle_join; DELETE FROM chat')
    d.close()
    const r = runImport(db, 'imessage', file)
    expect(r).toMatchObject({ status: 'failed', code: 'source_empty' })
  })

  it('sem o arquivo: explica o que falta', () => {
    const r = runImport(db, 'imessage', path.join(dir, 'nao-existe', 'chat.db'))
    expect(r.status).toBe('failed')
    expect(r.code).toBe('source_missing')
  })
})

describe('ligações', () => {
  it('atendidas contam como encontro; perdidas, só como tentativa', () => {
    const file = path.join(dir, 'CallHistory.storedata')
    buildCallHistory(file)
    const r = runImport(db, 'calls', file)
    expect(r.status).toBe('ok')
    expect(r.stats).toMatchObject({ calls: 2, missed_calls: 2, calls_unknown: 1, facetime: 1, call_minutes: 7, contacts: 3 })
    const joao = idOf('calls', '+5511987654321')
    expect(db.prepare(`SELECT display_name FROM contact WHERE id = ?`).pluck().get(joao)).toBe('João Silva')
    expect(db.prepare(`SELECT ext_id, direction FROM interaction WHERE contact_id = ? ORDER BY timestamp`).all(joao)).toEqual([
      { ext_id: 'call:U1', direction: 'out' }, { ext_id: 'missed:U2', direction: 'in' },
    ])
    // ligou e a pessoa atendeu: é próximo, mesmo sem mensagem
    expect(db.prepare(`SELECT tier FROM contact_stats WHERE contact_id = ?`).pluck().get(personOf(joao))).toBe('proximo')
    // a Bia só ligou e ninguém atendeu: fica na periferia
    expect(db.prepare(`SELECT tier FROM contact_stats WHERE contact_id = ?`).pluck().get(personOf(idOf('calls', '+5531988887777')))).toBe('periferia')
  })
})

describe('mail do mac', () => {
  it('enviados e recebidos, sem newsletter, spam, automático nem cópia repetida do Gmail', () => {
    const file = path.join(dir, 'Envelope Index')
    buildEnvelopeIndex(file)
    const r = runImport(db, 'macmail', file)
    expect(r.status).toBe('ok')
    expect(r.stats).toMatchObject({ me_emails: 1, emails_sent: 3, emails_received: 1, emails_bulk: 2, emails_junk: 1, contacts: 2 })
    const joao = idOf('macmail', 'joao@acme.com')
    expect(db.prepare(`SELECT display_name FROM contact WHERE id = ?`).pluck().get(joao)).toBe('João Silva')
    expect(db.prepare(`SELECT direction, count(*) n FROM interaction WHERE contact_id = ? GROUP BY direction ORDER BY direction`).all(joao)).toEqual([{ direction: 'in', n: 1 }, { direction: 'out', n: 2 }])
    // a Ana veio sem nome: fica com o começo do email
    expect(db.prepare(`SELECT display_name FROM contact WHERE source = 'macmail' AND source_id = 'ana@exemplo.com'`).pluck().get()).toBe('ana')
  })
})

describe('agenda do mac', () => {
  it('reuniões que você foi, sem recusadas, canceladas, salas nem eventos grandes', () => {
    const file = path.join(dir, 'Calendar.sqlitedb')
    buildCalendarDb(file)
    const r = runImport(db, 'maccal', file)
    expect(r.status).toBe('ok')
    expect(r.stats).toMatchObject({ meetings: 2, meetings_declined: 1, meetings_cancelled: 1, meetings_too_big: 1, contacts: 2 })
    const joao = idOf('maccal', 'joao@acme.com')
    expect(db.prepare(`SELECT display_name FROM contact WHERE id = ?`).pluck().get(joao)).toBe('João Silva')
    expect(db.prepare(`SELECT ext_id, direction FROM interaction WHERE contact_id = ?`).all(joao)).toEqual([{ ext_id: expect.stringMatching(/^cal:UID-1:/), direction: 'out' }])
    expect(idOf('maccal', 'sala3@resource.calendar.google.com')).toBeUndefined()
    // reunião conta como encontro: o João vira próximo
    expect(db.prepare(`SELECT tier FROM contact_stats WHERE contact_id = ?`).pluck().get(personOf(joao))).toBe('proximo')
  })
})
