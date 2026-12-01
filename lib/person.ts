import type { DB } from '../db'
import { loadChannels, type Channel } from './channels'

export type PersonSummary = {
  id: number; name: string | null; source: string; company: string | null; position: string | null; handle: string | null
  tier: string; score: number; msgTotal: number; msgOut: number; msgIn: number; first: string | null; last: string | null
  groupCount: number; photoId: number | null; phones: string[]; emails: string[]
  circles: { key: string; name: string; kind: string; msgs: number }[]
  months: { m: string; inn: number; out: number }[]
  channels: Channel[]
}

export function loadPerson(db: DB, id: number): PersonSummary | null {
  const c = db.prepare(`
    SELECT c.id, c.display_name name, c.source, COALESCE(s.company, c.company) company, COALESCE(s.position, c.position) position, c.handle, s.photo_id photoId,
      COALESCE(s.tier, 'periferia') tier, COALESCE(s.score, 0) score, COALESCE(s.msg_total, 0) msgTotal, COALESCE(s.msg_out, 0) msgOut,
      COALESCE(s.msg_in, 0) msgIn, s.first_interaction first, s.last_interaction last, COALESCE(s.group_count, 0) groupCount
    FROM contact c LEFT JOIN contact_stats s ON s.contact_id = c.id WHERE c.id = ?`).get(id) as Omit<PersonSummary, 'phones' | 'emails' | 'circles' | 'months' | 'channels'> | undefined
  if (!c) return null
  return {
    ...c,
    channels: loadChannels(db, id),
    phones: db.prepare(`SELECT COALESCE(e164, raw) FROM contact_phone WHERE contact_id = ?`).pluck().all(id) as string[],
    emails: db.prepare(`SELECT email FROM contact_email WHERE contact_id = ?`).pluck().all(id) as string[],
    circles: db.prepare(`
      SELECT ci.key, ci.name, ci.kind, cm.msgs FROM circle_member cm JOIN circle ci ON ci.id = cm.circle_id
      LEFT JOIN circle_label l ON l.key = ci.key WHERE cm.contact_id = ? AND COALESCE(l.hidden, 0) = 0
      ORDER BY ci.kind = 'comunidade', cm.weight DESC LIMIT 30`).all(id) as PersonSummary['circles'],
    months: lastMonths(db, id),
  }
}

/** Mensagens por mês nos últimos 12 meses (inclusive os vazios), somando todos os registros da pessoa. */
function lastMonths(db: DB, id: number, n = 12): PersonSummary['months'] {
  const now = new Date()
  const keys = Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (n - 1 - i), 1))
    return d.toISOString().slice(0, 7)
  })
  const rows = db.prepare(`
    SELECT substr(i.timestamp, 1, 7) m, sum(i.direction = 'in') inn, sum(i.direction = 'out') out
    FROM interaction i WHERE i.timestamp >= ? AND i.contact_id IN (
      SELECT contact_id FROM contact_stats WHERE COALESCE(person_id, contact_id) = (SELECT COALESCE(person_id, contact_id) FROM contact_stats WHERE contact_id = ?)
      UNION SELECT ?)
    GROUP BY m`).all(`${keys[0]}-01`, id, id) as PersonSummary['months']
  const by = new Map(rows.map((r) => [r.m, r]))
  return keys.map((m) => by.get(m) ?? { m, inn: 0, out: 0 })
}
