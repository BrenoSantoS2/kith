import { openDb } from '../db'
import { runImport, SOURCES, type Source } from '../importers'

const args = process.argv.slice(2)
const flags: Record<string, string> = {}
const pos: string[] = []
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) flags[args[i].slice(2)] = args[++i]
  else pos.push(args[i])
}
const [source, file = ''] = pos
if (!source || !SOURCES.includes(source as Source)) {
  console.error(`uso: pnpm run import <${SOURCES.join('|')}> [caminho] [--me "Seu Nome"|url|email] [--date-format dmy|mdy] [--db arquivo]
  whatsapp sem caminho lê o ChatStorage do WhatsApp Desktop.`)
  process.exit(1)
}
const db = openDb(flags.db)
const r = runImport(db, source as Source, file, { me: flags.me, dateFormat: flags['date-format'] as 'dmy' | 'mdy' | undefined })
console.log(`[${r.source}] ${r.status}`)
console.table(r.stats)
if (r.errors.length) {
  console.log(`${r.errors.length} erro(s):`)
  for (const e of r.errors.slice(0, 50)) console.log(' -', e.msg)
}
process.exit(r.status === 'failed' ? 1 : 0)
