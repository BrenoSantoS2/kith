import type { DB } from '../db'
import { contactKey, pairKey } from '../db/people'
import { badgeFor, type SourceBadge } from './source-badges'

export type MatchSide = {
  id: number; source: string; name: string | null; company: string | null; position: string | null; profileUrl: string | null
  phone: string | null; savedName: string | null; pushName: string | null; tier: string; msgTotal: number; circles: string[]; photoId: number | null
  email: string | null
  /** de onde vem ESTE registro */
  badge: SourceBadge
  /** outras fontes já unidas a essa pessoa */
  also: SourceBadge[]
}
export type MatchRow = { a: MatchSide; b: MatchSide; score: number; reason: string; method: string | null }

function side(db: DB, id: number): MatchSide {
  const r = db.prepare(`
    SELECT c.id, c.source, c.display_name name, c.company, c.position, c.profile_url profileUrl,
      json_extract(c.extra_json, '$.saved_name') savedName, json_extract(c.extra_json, '$.push_name') pushName,
      (SELECT COALESCE(e164, raw) FROM contact_phone WHERE contact_id = c.id LIMIT 1) phone,
      (SELECT email FROM contact_email WHERE contact_id = c.id LIMIT 1) email, json_extract(c.extra_json, '$.origin') origin, COALESCE(s.person_id, c.id) pid,
      COALESCE(p.tier, 'periferia') tier, COALESCE(p.msg_total, 0) msgTotal, p.circles,
      CASE WHEN json_extract(c.extra_json, '$.photo') IS NOT NULL THEN c.id ELSE p.photo_id END photoId
    FROM contact c JOIN contact_stats s ON s.contact_id = c.id LEFT JOIN contact_stats p ON p.contact_id = COALESCE(s.person_id, c.id)
    WHERE c.id = ?`).get(id) as Omit<MatchSide, 'circles' | 'badge' | 'also'> & { circles: string | null; origin: string | null; pid: number }
  const others = db.prepare(`
    SELECT c2.source, json_extract(c2.extra_json, '$.origin') origin FROM contact c2 JOIN contact_stats s2 ON s2.contact_id = c2.id
    WHERE COALESCE(s2.person_id, c2.id) = ? AND c2.id != ?`).all(r.pid, id) as { source: string; origin: string | null }[]
  const badge = badgeFor(r.source, r.origin)
  const also = [...new Map(others.map((o) => badgeFor(o.source, o.origin)).filter((b) => b.key !== badge.key).map((b) => [b.key, b])).values()]
  const { origin: _o, pid: _p, ...rest } = r
  void _o; void _p
  return { ...rest, circles: r.circles ? (JSON.parse(r.circles) as string[]) : [], badge, also }
}

/** Candidatos pendentes, do mais provável pro menos. */
export function pendingMatches(db: DB, limit = 300): MatchRow[] {
  const rows = db.prepare(`SELECT a_id, b_id, score, reason FROM match_candidate ORDER BY score DESC, a_id LIMIT ?`).all(limit) as { a_id: number; b_id: number; score: number; reason: string }[]
  return rows.map((r) => ({ a: side(db, r.a_id), b: side(db, r.b_id), score: r.score, reason: r.reason, method: null }))
}

/** Uniões já feitas (automáticas e confirmadas), pra auditoria. */
export function linkedMatches(db: DB, limit = 500): MatchRow[] {
  const rows = db.prepare(`
    SELECT s.person_id a, s.contact_id b, s.link_score score, s.link_method method FROM contact_stats s
    WHERE s.person_id IS NOT NULL AND s.person_id != s.contact_id ORDER BY s.link_method = 'confirmado', s.link_score ASC LIMIT ?`).all(limit) as { a: number; b: number; score: number; method: string }[]
  const label: Record<string, string> = { nome: 'nome', telefone: 'telefone igual', email: 'email igual', confirmado: 'confirmado por você' }
  return rows.map((r) => ({ a: side(db, r.a), b: side(db, r.b), score: r.score ?? 1, reason: label[r.method] ?? r.method ?? '—', method: r.method }))
}

export function countPending(db: DB): number {
  return db.prepare(`SELECT count(*) FROM match_candidate`).pluck().get() as number
}

export function decide(db: DB, a: number, b: number, decision: 'same' | 'different' | 'clear') {
  const k = (id: number) => {
    const r = db.prepare(`SELECT source, source_id FROM contact WHERE id = ?`).get(id) as { source: string; source_id: string } | undefined
    if (!r) throw new Error(`contato ${id} não existe`)
    return contactKey(r.source, r.source_id)
  }
  const [x, y] = pairKey(k(a), k(b))
  if (x === y) throw new Error('mesmo contato')
  if (decision === 'clear') db.prepare(`DELETE FROM match_decision WHERE a_key = ? AND b_key = ?`).run(x, y)
  else db.prepare(`INSERT INTO match_decision(a_key, b_key, decision, decided_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(a_key, b_key) DO UPDATE SET decision = excluded.decision, decided_at = excluded.decided_at`).run(x, y, decision, new Date().toISOString())
}

