import Database from 'better-sqlite3'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Bancos dos apps do Mac (Mensagens, Telefone, Calendário, Mail): ficam em pastas protegidas, então o Kith precisa de
// Acesso Total ao Disco. O banco é copiado (com o -wal e o -shm) pra uma pasta temporária antes de abrir: o app dono
// continua escrevendo nele sem travar, e o original nunca é tocado.

/** Erro com código: a tela de Importar mostra o botão certo (abrir os Ajustes do Mac) em vez do texto técnico. */
export const coded = (code: string, message: string) => Object.assign(new Error(message), { code })

export const NEEDS_DISK_ACCESS = 'needs_disk_access'

/** Confere se dá pra ler o arquivo; sem permissão, pede o Acesso Total ao Disco; sem o arquivo, explica o que falta. */
export function checkMacFile(file: string, what: string, missing: string) {
  try {
    fs.accessSync(file, fs.constants.R_OK)
    return
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code === 'EPERM' || code === 'EACCES') throw coded(NEEDS_DISK_ACCESS, `O Mac não deixou o Kith ler ${what}. Falta dar Acesso Total ao Disco pro Kith.`)
  }
  // sem o arquivo: ou o app nunca foi usado neste Mac, ou o Mac está escondendo a pasta (sem permissão)
  const parent = path.dirname(file)
  try {
    fs.readdirSync(parent)
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code === 'EPERM' || code === 'EACCES') throw coded(NEEDS_DISK_ACCESS, `O Mac não deixou o Kith ler ${what}. Falta dar Acesso Total ao Disco pro Kith.`)
  }
  throw coded('source_missing', missing)
}

/** Abre uma cópia do banco só pra leitura, roda `fn` e apaga a cópia. */
export function withDbCopy<T>(file: string, fn: (db: Database.Database) => T): T {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kith-mac-'))
  try {
    const copy = path.join(tmp, path.basename(file))
    for (const suf of ['', '-wal', '-shm']) if (fs.existsSync(file + suf)) fs.copyFileSync(file + suf, copy + suf)
    const db = new Database(copy, { readonly: true, fileMustExist: true })
    try {
      return fn(db)
    } finally {
      db.close()
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

/** Tabelas e colunas do banco: os apps da Apple mudam o schema entre versões do macOS. */
export function schemaOf(db: Database.Database): Map<string, Set<string>> {
  const tables = new Map<string, Set<string>>()
  for (const { name } of db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[]) {
    tables.set(name, new Set((db.prepare(`PRAGMA table_info("${name}")`).all() as { name: string }[]).map((c) => c.name)))
  }
  return tables
}

/** Falta tabela ou coluna essencial: erro claro (o macOS mudou o formato) em vez de um SQL quebrado. */
export function requireColumns(tables: Map<string, Set<string>>, need: Record<string, string[]>, app: string) {
  for (const [t, cols] of Object.entries(need)) for (const c of cols) {
    if (!tables.get(t)?.has(c)) throw new Error(`o ${app} deste Mac está num formato que o Kith ainda não conhece (falta ${t}.${c})`)
  }
}

/** Coluna opcional: o nome dela, ou NULL com o mesmo nome quando não existe nesta versão. */
export const optional = (tables: Map<string, Set<string>>, table: string, col: string, alias = col) =>
  tables.get(table)?.has(col) ? `${table}.${col} AS ${alias}` : `NULL AS ${alias}`

/** Datas da Apple: segundos desde 2001-01-01 (as versões novas do Mensagens guardam em nanossegundos). */
export function macTime(v: unknown): string | null {
  if (v == null || v === '') return null
  let n = Number(v)
  if (!Number.isFinite(n) || n === 0) return null
  if (Math.abs(n) > 1e14) n = n / 1e9 // nanossegundos
  const ms = (n + 978307200) * 1000
  const d = new Date(ms)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** Telefone ou email de um "handle" da Apple (às vezes vem com "mailto:"/"tel:" ou como texto num BLOB). */
export function handleOf(v: unknown): { kind: 'phone' | 'email'; id: string } | null {
  const raw = (Buffer.isBuffer(v) ? v.toString('utf8') : typeof v === 'string' ? v : '').replace(/^(mailto|tel|sms|imessage|facetime):/i, '').trim()
  if (!raw) return null
  if (raw.includes('@')) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) ? { kind: 'email', id: raw.toLowerCase() } : null
  const digits = raw.replace(/[^\d+]/g, '')
  return digits.replace(/\D/g, '').length >= 8 ? { kind: 'phone', id: digits } : null
}
