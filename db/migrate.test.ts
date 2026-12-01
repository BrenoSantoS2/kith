import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { openDb } from '.'

describe('migração', () => {
  it('banco antigo (v7) migra sem perder correções do usuário', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kith-mig-')), 'kith.db')
    const old = new Database(file)
    old.exec(`
      CREATE TABLE company (key TEXT PRIMARY KEY, name TEXT NOT NULL, sector TEXT NOT NULL, people INTEGER NOT NULL);
      CREATE TABLE company_label (key TEXT PRIMARY KEY, sector TEXT, subsector TEXT);
      CREATE TABLE match_decision (a_key TEXT NOT NULL, b_key TEXT NOT NULL, decision TEXT NOT NULL, decided_at TEXT NOT NULL, PRIMARY KEY (a_key, b_key));
      CREATE TABLE circle_label (key TEXT PRIMARY KEY, name TEXT);
      INSERT INTO company_label VALUES ('xyzzy', 'saude', NULL);
      INSERT INTO match_decision VALUES ('a', 'b', 'same', 'x');
      INSERT INTO circle_label VALUES ('g:1', 'Galera');
      PRAGMA user_version = 7;
    `)
    old.close()
    const db = openDb(file)
    expect(db.prepare(`SELECT sector, domain FROM company_label`).get()).toEqual({ sector: 'saude', domain: null })
    expect(db.prepare(`SELECT count(*) FROM match_decision`).pluck().get()).toBe(1)
    expect(db.prepare(`SELECT name, hidden FROM circle_label`).get()).toEqual({ name: 'Galera', hidden: 0 })
    expect(db.prepare(`SELECT count(*) FROM pragma_table_info('company') WHERE name = 'logo_file'`).pluck().get()).toBe(1)
    expect(db.pragma('user_version', { simple: true })).toBe(8)
  })
})
