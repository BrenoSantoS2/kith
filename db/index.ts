import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import { SCHEMA } from './schema'
import { fold } from '../importers/shared/normalize'
import { rebuildMap } from './mapping'
import { aggregatePeople, linkPeople } from './people'
import { rebuildCompanies } from './companies'

export type DB = Database.Database

export const DATA_DIR = process.env.KITH_DATA_DIR ?? path.join(process.cwd(), 'data')

export function openDb(file = path.join(DATA_DIR, 'kith.db')): DB {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new Database(file)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.function('kith_fold', { deterministic: true }, (s: unknown) => fold(s == null ? '' : String(s)))
  // Migração: compara cada tabela com o schema esperado (não confia só no número da versão).
  //  - tabela DERIVADA com formato diferente: apaga e recria (é recalculada no refresh);
  //  - tabela com dado do usuário/import: ganha as colunas que faltam via ALTER, sem perder nada.
  migrate(db)
  return db
}

function migrate(db: DB) {
  const version = db.pragma('user_version', { simple: true }) as number
  const changed = syncSchema(db)
  db.exec(SCHEMA)
  if (changed || version < SCHEMA_VERSION) {
    refreshStats(db)
    db.pragma(`user_version = ${SCHEMA_VERSION}`)
  }
}

const SCHEMA_VERSION = 8

/** Recalculáveis: podem ser apagadas e recriadas a qualquer momento. */
const DERIVED_TABLES = new Set(['circle_thread', 'circle_member', 'circle', 'match_candidate', 'company', 'contact_stats'])

type Col = { name: string; type: string; notnull: number; dflt_value: string | null }
const columnsOf = (db: DB, table: string) => db.prepare(`PRAGMA table_info("${table}")`).all() as Col[]

/** Alinha as tabelas existentes ao SCHEMA. Devolve true se mexeu em algo. */
function syncSchema(db: DB): boolean {
  const ref = new Database(':memory:')
  ref.exec(SCHEMA)
  let changed = false
  try {
    const tables = (ref.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).pluck().all() as string[])
    for (const t of tables) {
      const have = columnsOf(db, t)
      if (!have.length) continue // ainda não existe: o SCHEMA cria
      const haveNames = new Set(have.map((c) => c.name))
      const missing = columnsOf(ref, t).filter((c) => !haveNames.has(c.name))
      if (!missing.length) continue
      changed = true
      if (DERIVED_TABLES.has(t)) {
        db.exec(`DROP TABLE "${t}"`)
        continue
      }
      for (const c of missing) {
        const dflt = c.dflt_value != null ? ` DEFAULT ${c.dflt_value}` : ''
        db.exec(`ALTER TABLE "${t}" ADD COLUMN ${c.name} ${c.type}${c.notnull && dflt ? ' NOT NULL' : ''}${dflt}`)
      }
    }
  } finally {
    ref.close()
  }
  return changed
}

const g = globalThis as unknown as { __kithDb?: DB; __kithSchema?: string }
export function getDb(): DB {
  if (!g.__kithDb) { g.__kithDb = openDb(); g.__kithSchema = SCHEMA }
  // em dev o módulo recarrega mas a conexão fica: schema novo migra a conexão existente
  else if (g.__kithSchema !== SCHEMA) { migrate(g.__kithDb); g.__kithSchema = SCHEMA }
  return g.__kithDb
}

export function refreshStats(db: DB) {
  db.transaction(() => {
    db.exec(`DELETE FROM contact_stats`)
    db.exec(`
      INSERT INTO contact_stats (contact_id, msg_total, msg_out, msg_in, first_interaction, last_interaction,
        thread_count, group_count, phones, emails, search)
      SELECT c.id,
        COALESCE(i.total, 0), COALESCE(i.out_n, 0), COALESCE(i.in_n, 0), i.first_ts, i.last_ts,
        COALESCE(t.thread_count, 0), COALESCE(t.group_count, 0),
        p.phones, e.emails,
        kith_fold(concat_ws(' ', c.display_name, c.first_name, c.last_name, c.company, c.position, c.handle,
                  p.phones, p.digits, e.emails))
      FROM contact c
      LEFT JOIN (SELECT contact_id, count(*) total, sum(direction = 'out') out_n, sum(direction = 'in') in_n,
                        min(timestamp) first_ts, max(timestamp) last_ts
                 FROM interaction WHERE contact_id IS NOT NULL GROUP BY contact_id) i ON i.contact_id = c.id
      LEFT JOIN (SELECT tm.contact_id, count(*) thread_count, sum(t.is_group) group_count
                 FROM thread_member tm JOIN thread t ON t.id = tm.thread_id WHERE tm.active = 1 GROUP BY tm.contact_id) t ON t.contact_id = c.id
      LEFT JOIN (SELECT contact_id, group_concat(COALESCE(e164, raw), ' ') phones,
                        group_concat(replace(COALESCE(e164, raw), '+', ''), ' ') digits
                 FROM contact_phone GROUP BY contact_id) p ON p.contact_id = c.id
      LEFT JOIN (SELECT contact_id, group_concat(email, ' ') emails FROM contact_email GROUP BY contact_id) e ON e.contact_id = c.id
    `)
    linkPeople(db)
    aggregatePeople(db)
    rebuildMap(db)
    rebuildCompanies(db)
  })()
}
