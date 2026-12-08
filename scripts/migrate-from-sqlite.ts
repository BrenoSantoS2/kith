// Leva a rede manual do banco local antigo (SQLite) para o Postgres.
//
//   DATABASE_URL=postgres://... node scripts/migrate-from-sqlite.ts [arquivo.db]          (só mostra o que faria)
//   DATABASE_URL=postgres://... node scripts/migrate-from-sqlite.ts [arquivo.db] --write  (grava)
//
// Lê o SQLite só para leitura. Só grava num Postgres com a tabela person vazia, numa transação:
// ou entra tudo, ou nada.
import { DatabaseSync } from 'node:sqlite'
import os from 'node:os'
import path from 'node:path'
import postgres from 'postgres'
import { SCHEMA } from '../lib/db.ts'

const args = process.argv.slice(2)
const write = args.includes('--write')
const file = args.find((a) => !a.startsWith('--')) ?? path.join(os.homedir(), 'Library', 'Application Support', 'Kith', 'kith.db')
const url = process.env.DATABASE_URL
if (!url) {
  console.error('Defina DATABASE_URL (a connection string do Supabase).')
  process.exit(1)
}

type PersonRow = {
  id: number; name: string; linkedin_url: string | null; company: string | null; role: string | null; experience: string | null
  network_size: string | null; capital_access: string | null; closeness: string | null
  sectors_json: string; circles_json: string; relationship_types_json: string
  notes: string | null; next_contact_at: string | null; created_at: string; updated_at: string
}
type InteractionRow = { id: number; person_id: number; date: string; note: string; created_at: string }

const lite = new DatabaseSync(file, { readOnly: true })
const people = lite.prepare(`SELECT * FROM manual_network_person ORDER BY id`).all() as unknown as PersonRow[]
const interactions = lite.prepare(`SELECT * FROM manual_network_interaction ORDER BY id`).all() as unknown as InteractionRow[]
lite.close()
console.log(`${file}: ${people.length} pessoas, ${interactions.length} anotações`)

const jsonList = (s: string) => {
  try { const v = JSON.parse(s); return JSON.stringify(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []) } catch { return '[]' }
}

const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} })
try {
  await sql.unsafe(SCHEMA).simple()
  const [{ n }] = await sql<{ n: string }[]>`SELECT count(*) AS n FROM person`
  if (Number(n) > 0) {
    console.error(`O Postgres já tem ${n} pessoas. Nada foi gravado (o script só grava num banco vazio).`)
    process.exitCode = 1
  } else if (!write) {
    console.log('Simulação: nada foi gravado. Rode de novo com --write para gravar.')
  } else {
    await sql.begin(async (tx) => {
      for (const p of people) {
        await tx.unsafe(`
          INSERT INTO person (id, name, linkedin_url, company, role, experience, network_size, capital_access, closeness,
            sectors, circles, relationship_types, notes, next_contact_at, created_at, updated_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12::jsonb, $13, $14::date, $15::timestamptz, $16::timestamptz)
        `, [p.id, p.name, p.linkedin_url, p.company, p.role, p.experience, p.network_size, p.capital_access, p.closeness,
          jsonList(p.sectors_json), jsonList(p.circles_json), jsonList(p.relationship_types_json), p.notes, p.next_contact_at, p.created_at, p.updated_at])
      }
      for (const i of interactions) {
        await tx.unsafe(`INSERT INTO interaction (id, person_id, "date", note, created_at) VALUES ($1, $2, $3::date, $4, $5::timestamptz)`,
          [i.id, i.person_id, i.date, i.note, i.created_at])
      }
      // os próximos ids continuam depois dos que vieram
      await tx.unsafe(`SELECT setval(pg_get_serial_sequence('person', 'id'), (SELECT COALESCE(max(id), 0) + 1 FROM person), false)`)
      await tx.unsafe(`SELECT setval(pg_get_serial_sequence('interaction', 'id'), (SELECT COALESCE(max(id), 0) + 1 FROM interaction), false)`)
    })
    console.log(`Gravado: ${people.length} pessoas e ${interactions.length} anotações.`)
  }
} finally {
  await sql.end()
}
