import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { openDb } from '../../db'
import { runImport } from '..'
import type { OutlookSnapshot } from '.'

describe('outlook', () => {
  it('reuniões e emails, sem recusadas, salas, "Outros" nem automáticos', () => {
    const snap: OutlookSnapshot = {
      me: 'voce@kith.test',
      events: [
        { id: 'E1', at: '2026-11-10T14:00:00.000Z', cancelled: false, isOrganizer: false, response: 'accepted', organizer: { email: 'joao@acme.com', name: 'João Silva' },
          attendees: [{ email: 'voce@kith.test', name: 'Você', resource: false }, { email: 'sala@acme.com', name: 'Sala', resource: true }] },
        { id: 'E2', at: '2026-11-11T14:00:00.000Z', cancelled: false, isOrganizer: false, response: 'declined', organizer: { email: 'joao@acme.com', name: 'João Silva' }, attendees: [] },
        { id: 'E3', at: '2026-11-12T14:00:00.000Z', cancelled: true, isOrganizer: true, response: 'organizer', organizer: null, attendees: [{ email: 'ana@x.com', name: 'Ana', resource: false }] },
      ],
      mails: [
        { id: '<m1@x>', at: '2026-11-01T10:00:00.000Z', out: true, from: null, to: [{ email: 'ana@x.com', name: 'Ana Lima' }, { email: 'voce@kith.test', name: null }], other: false },
        { id: '<m2@x>', at: '2026-11-02T10:00:00.000Z', out: false, from: { email: 'ana@x.com', name: 'Ana Lima' }, to: [{ email: 'voce@kith.test', name: null }], other: false },
        { id: '<m3@x>', at: '2026-11-03T10:00:00.000Z', out: false, from: { email: 'promo@loja.com', name: 'Loja' }, to: [], other: true },
        { id: '<m4@x>', at: '2026-11-04T10:00:00.000Z', out: false, from: { email: 'no-reply@banco.com', name: 'Banco' }, to: [], other: false },
      ],
    }
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kith-outlook-')), 'snap.json')
    fs.writeFileSync(file, JSON.stringify(snap))
    const db = openDb(':memory:')
    const r = runImport(db, 'outlook', file)
    expect(r.status).toBe('ok')
    expect(r.stats).toMatchObject({ meetings: 1, meetings_declined: 1, meetings_cancelled: 1, emails_sent: 1, emails_received: 1, emails_bulk: 2, contacts: 2 })
    expect(db.prepare(`SELECT source_id, display_name FROM contact WHERE source = 'outlook' ORDER BY source_id`).all()).toEqual([
      { source_id: 'ana@x.com', display_name: 'Ana Lima' }, { source_id: 'joao@acme.com', display_name: 'João Silva' },
    ])
    const joao = db.prepare(`SELECT id FROM contact WHERE source = 'outlook' AND source_id = 'joao@acme.com'`).pluck().get()
    expect(db.prepare(`SELECT ext_id, direction FROM interaction WHERE contact_id = ?`).all(joao)).toEqual([{ ext_id: 'cal:E1:2026-11-10T14:00:00.000Z:joao@acme.com', direction: 'out' }])
  })
})
