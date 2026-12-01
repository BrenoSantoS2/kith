import { beforeEach, describe, expect, it } from 'vitest'
import { openDb, refreshStats, type DB } from '../db'
import { loadChannels } from './channels'

let db: DB
let seq = 0
const contact = (source: string, sourceId: string, name: string, extra: Record<string, unknown> = {}, more: Record<string, unknown> = {}) =>
  Number(db.prepare(`INSERT INTO contact(source, source_id, display_name, extra_json, profile_url, handle, connected_on, company, position)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(source, sourceId, name, JSON.stringify(extra), more.profile_url ?? null, more.handle ?? null, more.connected_on ?? null, more.company ?? null, more.position ?? null).lastInsertRowid)
const msg = (id: number, extId: string, dir: 'in' | 'out', threadId: number | null = null) =>
  db.prepare(`INSERT INTO interaction(contact_id, thread_id, source, ext_id, timestamp, direction) VALUES (?, ?, (SELECT source FROM contact WHERE id = ?), ?, ?, ?)`)
    .run(id, threadId, id, `${extId}${++seq}`, '2026-11-10T12:00:00.000Z', dir)

beforeEach(() => { db = openDb(':memory:'); seq = 0 })

describe('loadChannels', () => {
  it('um card por canal da pessoa unificada, com link pra cada plataforma', () => {
    const wa = contact('whatsapp', '5511987654321@s.whatsapp.net', 'Ana Ribeiro', { saved_name: 'Ana Ribeiro' })
    db.prepare(`INSERT INTO contact_phone VALUES (?, '+5511987654321', '+5511987654321', '+551187654321')`).run(wa)
    const t = Number(db.prepare(`INSERT INTO thread(source, source_thread_id, is_group) VALUES ('whatsapp', 'x', 0)`).run().lastInsertRowid)
    msg(wa, 'w', 'out', t); msg(wa, 'w', 'in', t)
    const li = contact('linkedin', 'https://www.linkedin.com/in/ana', 'Ana Ribeiro', {}, { profile_url: 'https://www.linkedin.com/in/ana', connected_on: '2024-01-01', company: 'Nubank', position: 'PM' })
    const g = contact('google', 'ana@nubank.com.br', 'Ana', { origin: 'gmail' })
    db.prepare(`INSERT INTO contact_email VALUES (?, 'ana@nubank.com.br')`).run(g)
    db.prepare(`INSERT INTO contact_email VALUES (?, 'ana@nubank.com.br')`).run(li) // liga google x linkedin por email
    msg(g, 'mail:', 'out'); msg(g, 'cal:', 'out'); msg(g, 'cal:', 'out')
    refreshStats(db)

    const channels = loadChannels(db, li) // pelo registro secundário também funciona
    const byKind = Object.fromEntries(channels.map((c) => [c.kind, c]))
    expect(Object.keys(byKind).sort()).toEqual(['calendar', 'gmail', 'linkedin', 'whatsapp'])
    expect(byKind.whatsapp.link?.href).toBe('https://wa.me/5511987654321')
    expect(byKind.whatsapp.summary).toContain('2 mensagens diretas')
    expect(byKind.linkedin.link?.href).toBe('https://www.linkedin.com/in/ana')
    expect(byKind.linkedin.details[0]).toBe('PM · Nubank')
    expect(byKind.gmail.link?.href).toContain('mail.google.com')
    expect(byKind.calendar.summary).toBe('2 reuniões')
    expect(channels[0].kind).toBe('calendar') // reunião pesa mais
  })

  it('WhatsApp só com @lid e sem telefone não tem botão', () => {
    contact('whatsapp', '123@lid', 'Fulano')
    refreshStats(db)
    const [c] = loadChannels(db, 1)
    expect(c.link).toBeNull()
  })
})
