import type { DB } from '../../db'

// Leitura das mensagens (texto do WhatsApp e do direct do Instagram, em message_text) pras ferramentas do chat.

const MAX_BODY = 500
const MAX_CHARS = 30_000 // ~8k tokens por chamada

type Row = { id: number; thread_id: number; ts: string; direction: 'in' | 'out'; contact_id: number | null; body: string }
export type Line = { at: string; from: string; from_id?: number; text: string }

const clip = (s: string) => (s.length > MAX_BODY ? s.slice(0, MAX_BODY) + '…' : s)

/** Todos os registros (contact ids) da mesma pessoa unificada. */
function recordsOf(db: DB, id: number): number[] {
  const pid = (db.prepare(`SELECT COALESCE(person_id, contact_id) FROM contact_stats WHERE contact_id = ?`).pluck().get(id) as number | undefined) ?? id
  return db.prepare(`SELECT contact_id FROM contact_stats WHERE COALESCE(person_id, contact_id) = ?`).pluck().all(pid) as number[]
}

function namer(db: DB) {
  const cache = new Map<number, { name: string; id: number }>()
  return (r: Pick<Row, 'direction' | 'contact_id'>): { from: string; from_id?: number } => {
    if (r.direction === 'out') return { from: 'você' }
    if (r.contact_id == null) return { from: '?' }
    if (!cache.has(r.contact_id)) {
      const x = db.prepare(`SELECT c.id, c.display_name name FROM contact c JOIN contact_stats s ON c.id = COALESCE(s.person_id, s.contact_id) WHERE s.contact_id = ?`).get(r.contact_id) as { id: number; name: string } | undefined
      cache.set(r.contact_id, x ?? { id: r.contact_id, name: '?' })
    }
    const x = cache.get(r.contact_id)!
    return { from: x.name, from_id: x.id }
  }
}

// GROUP BY tira as repetidas: o WhatsApp às vezes guarda a mesma mensagem duas vezes (mesmo stanza id)
const SELECT = `SELECT min(i.id) id, i.thread_id, i.timestamp ts, i.direction, i.contact_id, m.body FROM interaction i JOIN message_text m ON m.interaction_id = i.id`
const DEDUP = `GROUP BY i.thread_id, i.timestamp, m.body`

/** Fontes que têm conversa com texto (privadas e grupos), e o nome de cada app. */
const APP: Record<string, string> = { whatsapp: 'WhatsApp', instagram: 'Instagram', imessage: 'iMessage', telegram: 'Telegram', messenger: 'Messenger' }
const CHAT_SOURCES = Object.keys(APP).map((s) => `'${s}'`).join(', ')

/** "privado no WhatsApp com X" / "grupo “Y” no Instagram (N pessoas)". */
function chatLabel(db: DB, id: number): string {
  const t = db.prepare(`SELECT source, title, is_group, member_count FROM thread WHERE id = ?`).get(id) as { source: string; title: string | null; is_group: number; member_count: number | null }
  const app = APP[t.source] ?? t.source
  // privada sem título (iMessage não tem nome): o nome da pessoa, nunca o telefone
  const title = t.title ?? (t.is_group ? null : db.prepare(`SELECT c.display_name FROM thread_member tm JOIN contact_stats s ON s.contact_id = tm.contact_id JOIN contact c ON c.id = COALESCE(s.person_id, s.contact_id) WHERE tm.thread_id = ? AND c.display_name IS NOT NULL LIMIT 1`).pluck().get(id) as string | undefined)
  return t.is_group ? `grupo “${title ?? '?'}” no ${app} (${t.member_count ?? '?'} pessoas)` : `privado no ${app} com ${title ?? '?'}`
}

/** Termos do usuário → consulta FTS5 segura (cada termo entre aspas, prefixo com *). */
function ftsQuery(q: string, mode: 'all' | 'any'): string {
  const terms = q.split(/\s+OR\s+|[,;]/i)
    .map((t) => t.replace(/["*()^:]/g, ' ').split(/\s+/).filter(Boolean))
    .filter((w) => w.length)
    .map((w) => (w.length > 1 ? `"${w.join(' ')}"` : `"${w[0]}"*`))
  return terms.join(mode === 'any' || /\s+OR\s+|[,;]/i.test(q) ? ' OR ' : ' AND ')
}

export function searchMessages(db: DB, input: { query: string; person_id?: number; since?: string; limit?: number }) {
  const match = ftsQuery(input.query, 'all')
  if (!match) return { error: 'query vazia' }
  const where = [`message_fts MATCH @match`]
  const args: Record<string, unknown> = { match, limit: Math.min(Math.max(input.limit ?? 20, 1), 40) }
  if (input.since) { where.push(`i.timestamp >= @since`); args.since = input.since }
  if (input.person_id != null) {
    // o que a pessoa escreveu, ou qualquer coisa no privado com ela
    const recs = JSON.stringify(recordsOf(db, input.person_id))
    where.push(`(i.contact_id IN (SELECT value FROM json_each(@recs)) OR i.thread_id IN (SELECT tm.thread_id FROM thread_member tm JOIN thread t ON t.id = tm.thread_id AND t.is_group = 0 WHERE tm.contact_id IN (SELECT value FROM json_each(@recs))))`)
    args.recs = recs
  }
  const hits = db.prepare(`
    SELECT i.id, i.thread_id, i.timestamp ts, i.direction, i.contact_id, m.body FROM message_fts f
    JOIN message_text m ON m.interaction_id = f.rowid JOIN interaction i ON i.id = m.interaction_id
    WHERE ${where.join(' AND ')} ORDER BY f.rank LIMIT @limit * 2`).all(args) as Row[]
  const total = db.prepare(`SELECT count(*) FROM message_fts f JOIN interaction i ON i.id = f.rowid WHERE ${where.join(' AND ')}`).pluck().get(args) as number

  const name = namer(db)
  const before = db.prepare(`${SELECT} WHERE i.thread_id = ? AND i.timestamp < ? ${DEDUP} ORDER BY i.timestamp DESC LIMIT 2`)
  const after = db.prepare(`${SELECT} WHERE i.thread_id = ? AND i.timestamp > ? ${DEDUP} ORDER BY i.timestamp ASC LIMIT 2`)
  const line = (r: Row): Line => ({ at: r.ts.slice(0, 16).replace('T', ' '), ...name(r), text: clip(r.body) })
  let size = 0
  const results = []
  const seen = new Set<string>()
  for (const h of hits.sort((a, b) => b.ts.localeCompare(a.ts))) {
    const k = `${h.thread_id}|${h.ts}|${h.body}`
    if (seen.has(k)) continue
    seen.add(k)
    const item = {
      chat: chatLabel(db, h.thread_id),
      context: [...(before.all(h.thread_id, h.ts) as Row[]).reverse().map(line), { ...line(h), match: true }, ...(after.all(h.thread_id, h.ts) as Row[]).map(line)],
    }
    size += JSON.stringify(item).length
    if (size > MAX_CHARS) break
    results.push(item)
  }
  return { total, shown: results.length, query: match, results }
}

export function readConversation(db: DB, input: { person_id?: number; chat?: string; before?: string; limit?: number }) {
  let threads: number[] = []
  if (input.person_id != null) {
    threads = db.prepare(`SELECT DISTINCT tm.thread_id FROM thread_member tm JOIN thread t ON t.id = tm.thread_id AND t.is_group = 0 AND t.source IN (${CHAT_SOURCES}) WHERE tm.contact_id IN (SELECT value FROM json_each(?))`).pluck().all(JSON.stringify(recordsOf(db, input.person_id))) as number[]
  } else if (input.chat) {
    const t = db.prepare(`SELECT id FROM thread WHERE source IN (${CHAT_SOURCES}) AND kith_fold(title) LIKE ? ORDER BY (SELECT count(*) FROM interaction WHERE thread_id = thread.id) DESC LIMIT 1`).pluck().get(`%${input.chat.toLowerCase()}%`) as number | undefined
    if (t) threads = [t]
  }
  if (!threads.length) return { error: input.person_id != null ? 'sem conversa no WhatsApp nem no Instagram com essa pessoa' : `nenhuma conversa “${input.chat}”` }
  const limit = Math.min(Math.max(input.limit ?? 60, 1), 200)
  const rows = (db.prepare(`${SELECT} WHERE i.thread_id IN (SELECT value FROM json_each(?)) AND i.timestamp < ? ${DEDUP} ORDER BY i.timestamp DESC LIMIT ?`)
    .all(JSON.stringify(threads), input.before ?? '9999', limit) as Row[]).reverse()
  const name = namer(db)
  const lines: Line[] = []
  let size = 0
  for (const r of rows.reverse()) { // do mais novo pro mais velho até caber
    const l = { at: r.ts.slice(0, 16).replace('T', ' '), ...name(r), text: clip(r.body) }
    size += JSON.stringify(l).length
    if (size > MAX_CHARS) break
    lines.unshift(l)
  }
  return {
    chat: threads.map((t) => chatLabel(db, t)).join(' + '),
    shown: lines.length, oldest: lines[0]?.at, newest: lines.at(-1)?.at,
    note: lines.length && rows.length >= limit ? 'tem mais antigas: chame de novo com before = oldest' : undefined,
    messages: lines,
  }
}
