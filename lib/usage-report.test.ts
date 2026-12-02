import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDb, refreshStats, type DB } from '../db'
import { runImport } from '../importers'
import { getSetting, setSetting } from './settings'

// o servidor do Kith falso: KITH_API é lido quando lib/settings carrega, então o endereço vem antes de qualquer import
const PORT = vi.hoisted(() => {
  const port = 47_000 + Math.floor(Math.random() * 1000)
  process.env.KITH_API_URL = `http://127.0.0.1:${port}`
  process.env.KITH_APP_VERSION = '9.9.9'
  return port
})

const FX = path.join(__dirname, '..', 'fixtures')
let db: DB
let dataDir: string
let received: { license: string | undefined; body: Record<string, unknown> }[] = []
let server: http.Server
let mod: typeof import('./usage-report')

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => { raw += c })
    req.on('end', () => { received.push({ license: req.headers['x-kith-license'] as string | undefined, body: JSON.parse(raw) }); res.writeHead(204).end() })
  })
  await new Promise<void>((r) => server.listen(PORT, '127.0.0.1', r))
  mod = await import('./usage-report')
})
afterAll(() => { server.close(); delete process.env.KITH_API_URL; delete process.env.KITH_APP_VERSION })
beforeEach(() => {
  received = []
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kith-test-'))
  db = openDb(':memory:')
})

describe('resumo de uso', () => {
  it('só nomes de fonte e números', () => {
    runImport(db, 'vcard', path.join(FX, 'vcard/contacts.vcf'), { dataDir })
    runImport(db, 'linkedin', path.join(FX, 'linkedin'), { dataDir })
    refreshStats(db)
    const r = mod.usageSnapshot(db)
    expect(r.version).toBe('9.9.9')
    expect(r.sources.map((s) => s.source).sort()).toEqual(['linkedin', 'vcard'])
    for (const s of r.sources) {
      expect(s.contacts).toBeGreaterThan(0)
      expect(s.imports).toBe(1)
      expect(Object.keys(s).sort()).toEqual(['contacts', 'failed', 'imports', 'last', 'source'])
    }
    expect(Object.keys(r.totals).sort()).toEqual(['chats', 'conhecido', 'proximo'])
    // nada de nome, telefone ou email no que sai
    const text = JSON.stringify(r)
    for (const name of db.prepare(`SELECT display_name FROM contact WHERE display_name IS NOT NULL LIMIT 20`).pluck().all() as string[]) expect(text).not.toContain(name)
  })

  it('sem conta, não manda; com conta, manda e espera 12 h pra mandar de novo', async () => {
    await mod.reportUsage(db)
    expect(received).toHaveLength(0)
    setSetting(db, 'kith_license', 'k1.abc.def')
    await mod.reportUsage(db)
    await mod.reportUsage(db)
    expect(received).toHaveLength(1)
    expect(received[0].license).toBe('k1.abc.def')
    expect(getSetting(db, 'usage_reported_at')).toBeTruthy()
    // depois de importar (force), manda de novo na hora
    await mod.reportUsage(db, { force: true })
    expect(received).toHaveLength(2)
  })
})
