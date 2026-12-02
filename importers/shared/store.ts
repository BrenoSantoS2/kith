import path from 'node:path'
import type { DB } from '../../db'
import { normalizeEmail, normalizeName, normalizePhone } from './normalize'

export type ContactInput = {
  source_id: string
  display_name?: string | null
  first_name?: string | null
  last_name?: string | null
  company?: string | null
  position?: string | null
  profile_url?: string | null
  handle?: string | null
  connected_on?: string | null
  extra?: Record<string, unknown>
  phones?: unknown[]
  emails?: unknown[]
}

export type ImportOptions = { me?: string; dateFormat?: 'dmy' | 'mdy'; dataDir?: string }

export type ImportResult = {
  importId: number
  source: string
  status: 'ok' | 'with_errors' | 'failed'
  stats: Record<string, number>
  errors: { msg: string; ctx?: unknown }[]
  /** erro fatal com código (needs_disk_access, EPERM...): a tela usa pra mostrar o caminho certo */
  code?: string
}

const FIELDS = ['display_name', 'first_name', 'last_name', 'company', 'position', 'profile_url', 'handle', 'connected_on'] as const

/** Camada de escrita compartilhada pelos importadores. Upsert por (source, source_id). */
export class Store {
  importId: number
  errors: { msg: string; ctx?: unknown }[] = []
  stats: Record<string, number> = {}
  private contacts = new Set<number>()
  private threads = new Set<number>()
  private stmts

  constructor(public db: DB, public source: string, filePath: string, public dataDir = path.join(process.cwd(), 'data')) {
    this.importId = Number(
      db.prepare(`INSERT INTO source_import(source, file_path, imported_at) VALUES (?, ?, ?)`)
        .run(source, filePath, new Date().toISOString()).lastInsertRowid,
    )
    const cols = ['source', 'source_id', ...FIELDS, 'display_name_raw', 'extra_json', 'import_id']
    const insert = `INSERT INTO contact(${cols.join(',')}) VALUES (${cols.map((c) => '@' + c).join(',')})`
    const upd = (soft: boolean) =>
      FIELDS.map((f) => (soft ? `${f} = COALESCE(contact.${f}, excluded.${f})` : `${f} = COALESCE(excluded.${f}, contact.${f})`))
        .concat(['extra_json = json_patch(contact.extra_json, excluded.extra_json)', 'import_id = excluded.import_id'])
        .join(', ')
    this.stmts = {
      contact: db.prepare(`${insert} ON CONFLICT(source, source_id) DO UPDATE SET ${upd(false)} RETURNING id`),
      contactSoft: db.prepare(`${insert} ON CONFLICT(source, source_id) DO UPDATE SET ${upd(true)} RETURNING id`),
      phone: db.prepare(`INSERT OR IGNORE INTO contact_phone(contact_id, raw, e164, match_key) VALUES (?, ?, ?, ?)`),
      email: db.prepare(`INSERT OR IGNORE INTO contact_email(contact_id, email) VALUES (?, ?)`),
      thread: db.prepare(`INSERT INTO thread(source, source_thread_id, title, is_group, member_count) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(source, source_thread_id) DO UPDATE SET title = COALESCE(excluded.title, thread.title),
        is_group = excluded.is_group, member_count = COALESCE(excluded.member_count, thread.member_count) RETURNING id`),
      member: db.prepare(`INSERT INTO thread_member(thread_id, contact_id, active) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET active = 1`),
      formerMember: db.prepare(`INSERT OR IGNORE INTO thread_member(thread_id, contact_id, active) VALUES (?, ?, 0)`),
      memberCount: db.prepare(`UPDATE thread SET member_count = ? WHERE id = ?`),
      interaction: db.prepare(`INSERT OR IGNORE INTO interaction(contact_id, thread_id, source, ext_id, timestamp, direction) VALUES (?, ?, ?, ?, ?, ?)`),
      text: db.prepare(`INSERT INTO message_text(interaction_id, body) SELECT id, ? FROM interaction WHERE source = ? AND ext_id = ?
        ON CONFLICT(interaction_id) DO UPDATE SET body = excluded.body WHERE body != excluded.body`),
    }
  }

  /** soft=true: só preenche campos vazios (não sobrescreve dado melhor de outro arquivo). */
  upsertContact(c: ContactInput, soft = false): number {
    const row: Record<string, unknown> = { source: this.source, source_id: c.source_id, import_id: this.importId }
    for (const f of FIELDS) row[f] = c[f] ?? null
    row.display_name_raw = c.display_name ?? null
    row.display_name = normalizeName(c.display_name)
    row.first_name = normalizeName(c.first_name)
    row.last_name = normalizeName(c.last_name)
    row.extra_json = JSON.stringify(c.extra ?? {})
    const { id } = (soft ? this.stmts.contactSoft : this.stmts.contact).get(row) as { id: number }
    this.contacts.add(id)
    for (const p of c.phones ?? []) this.addPhone(id, p)
    for (const e of c.emails ?? []) this.addEmail(id, e)
    return id
  }

  addPhone(contactId: number, raw: unknown) {
    const p = normalizePhone(raw)
    if (p) this.stmts.phone.run(contactId, p.raw, p.e164, p.match_key)
  }

  addEmail(contactId: number, raw: unknown) {
    const e = normalizeEmail(raw)
    if (e) this.stmts.email.run(contactId, e)
  }

  upsertThread(t: { source_thread_id: string; title?: string | null; is_group?: boolean; member_count?: number | null }): number {
    const { id } = this.stmts.thread.get(this.source, t.source_thread_id, normalizeName(t.title), t.is_group ? 1 : 0, t.member_count ?? null) as { id: number }
    this.threads.add(id)
    return id
  }

  /** active=false: ex-membro (não rebaixa quem já está como membro atual). */
  addMember(threadId: number, contactId: number, active = true) {
    ;(active ? this.stmts.member : this.stmts.formerMember).run(threadId, contactId)
  }

  setMemberCount(threadId: number, n: number) {
    this.stmts.memberCount.run(n, threadId)
  }

  addInteraction(i: { contact_id: number | null; thread_id: number | null; ext_id: string; timestamp: string; direction: 'in' | 'out'; body?: string | null }) {
    this.stmts.interaction.run(i.contact_id, i.thread_id, this.source, i.ext_id, i.timestamp, i.direction)
    this.inc('interactions')
    const body = i.body?.trim()
    if (body) { this.stmts.text.run(body, this.source, i.ext_id); this.inc('texts') }
  }

  inc(key: string, n = 1) {
    this.stats[key] = (this.stats[key] ?? 0) + n
  }

  error(msg: string, ctx?: unknown) {
    if (this.errors.length < 1000) this.errors.push({ msg, ctx })
    this.inc('errors')
  }

  finish(fatal?: unknown): ImportResult {
    if (fatal) {
      this.errors.unshift({ msg: `FATAL: ${fatal instanceof Error ? fatal.message : String(fatal)}` })
      this.stats = {}
    } else {
      this.stats.contacts = this.contacts.size
      this.stats.threads = this.threads.size
    }
    const status = fatal ? 'failed' : this.errors.length ? 'with_errors' : 'ok'
    this.db.prepare(`UPDATE source_import SET status = ?, stats_json = ?, errors_json = ? WHERE id = ?`)
      .run(status, JSON.stringify(this.stats), JSON.stringify(this.errors), this.importId)
    const code = (fatal as { code?: unknown } | undefined)?.code
    return { importId: this.importId, source: this.source, status, stats: this.stats, errors: this.errors, ...(typeof code === 'string' ? { code } : {}) }
  }
}
