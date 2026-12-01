import type { DB } from '../db'

export type CircleCard = {
  key: string; kind: 'grupos' | 'empresa' | 'comunidade'; name: string; autoName: string; size: number; knownSize: number
  msgTotal: number; last: string | null; score: number; hidden: boolean; groups: number
  top: { id: number; name: string; tier: string; photoId: number | null }[]
}

export function listCircles(db: DB): CircleCard[] {
  const rows = db.prepare(`
    SELECT c.id, c.key, c.kind, c.name, c.auto_name autoName, c.size, c.known_size knownSize, c.msg_total msgTotal,
           c.last_interaction last, c.score, COALESCE(l.hidden, 0) hidden,
           (SELECT count(*) FROM circle_thread ct WHERE ct.circle_id = c.id) groups
    FROM circle c LEFT JOIN circle_label l ON l.key = c.key ORDER BY c.score DESC`).all() as (Omit<CircleCard, 'top' | 'hidden'> & { id: number; hidden: number })[]
  const top = db.prepare(`
    SELECT ct.id, COALESCE(ct.display_name, '—') name, s.tier, s.photo_id photoId FROM circle_member cm
    JOIN contact ct ON ct.id = cm.contact_id JOIN contact_stats s ON s.contact_id = ct.id
    WHERE cm.circle_id = ? AND s.tier != 'periferia' ORDER BY cm.weight DESC LIMIT 6`)
  return rows.map(({ id, hidden, ...r }) => ({ ...r, hidden: !!hidden, top: top.all(id) as CircleCard['top'] }))
}

export type CircleDetail = Omit<CircleCard, 'top'> & {
  msgOut: number
  threads: { id: number; title: string | null; source: string; members: number; msgs: number; last: string | null }[]
  members: { id: number; name: string | null; source: string; tier: string; weight: number; msgs: number; msgTotal: number; last: string | null; circles: string | null; photoId: number | null }[]
}

export function loadCircle(db: DB, key: string): CircleDetail | null {
  const c = db.prepare(`
    SELECT c.id, c.key, c.kind, c.name, c.auto_name autoName, c.size, c.known_size knownSize, c.msg_total msgTotal, c.msg_out msgOut,
           c.last_interaction last, c.score, COALESCE(l.hidden, 0) hidden,
           (SELECT count(*) FROM circle_thread ct WHERE ct.circle_id = c.id) groups
    FROM circle c LEFT JOIN circle_label l ON l.key = c.key WHERE c.key = ?`).get(key) as (Omit<CircleDetail, 'threads' | 'members' | 'hidden'> & { id: number; hidden: number }) | undefined
  if (!c) return null
  const { id, hidden, ...rest } = c
  return {
    ...rest,
    hidden: !!hidden,
    threads: db.prepare(`
      SELECT t.id, t.title, t.source, COALESCE(t.member_count, 0) members,
        (SELECT count(*) FROM interaction i WHERE i.thread_id = t.id) msgs, (SELECT max(timestamp) FROM interaction i WHERE i.thread_id = t.id) last
      FROM circle_thread ct JOIN thread t ON t.id = ct.thread_id WHERE ct.circle_id = ? ORDER BY msgs DESC`).all(id) as CircleDetail['threads'],
    members: db.prepare(`
      SELECT ct.id, ct.display_name name, ct.source, s.tier, cm.weight, cm.msgs, s.msg_total msgTotal, s.last_interaction last, s.circles, s.photo_id photoId
      FROM circle_member cm JOIN contact ct ON ct.id = cm.contact_id JOIN contact_stats s ON s.contact_id = ct.id
      WHERE cm.circle_id = ? AND s.is_self = 0
      ORDER BY CASE s.tier WHEN 'proximo' THEN 0 WHEN 'conhecido' THEN 1 ELSE 2 END, cm.weight DESC, s.score DESC`).all(id) as CircleDetail['members'],
  }
}
