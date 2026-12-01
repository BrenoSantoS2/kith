import type { DB } from '../db'
import type { Tier } from '../db/mapping'

// O que o mapa mental precisa, num JSON serializável. O layout acontece no cliente
// (lib/map-graph.ts); aqui só se escolhe o que entra e se limita o tamanho.

export type MapPerson = {
  id: number
  name: string
  tier: Tier
  score: number
  msgTotal: number
  msgOut: number
  last: string | null
  source: string
  sources: string[]
  company: string | null
  photoId: number | null
  /** chaves dos círculos (não-comunidade) em que está, por peso desc */
  circles: string[]
}

export type MapCircle = {
  key: string
  kind: 'grupos' | 'empresa' | 'comunidade'
  name: string
  autoName: string
  size: number
  knownSize: number
  msgTotal: number
  msgOut: number
  last: string | null
  score: number
  groups: { title: string | null; members: number; msgs: number }[]
  /** membros por peso desc (limitado a MAX_MEMBERS) */
  members: { id: number; weight: number; msgs: number }[]
}

export type MapModel = {
  self: { name: string | null }
  totals: { proximo: number; conhecido: number; periferia: number; circles: number; communities: number }
  circles: MapCircle[]
  communities: MapCircle[]
  people: Record<number, MapPerson>
  /** próximos sem nenhum círculo */
  direct: number[]
  /** próximos com quem você não fala há um tempo */
  cooling: number[]
  coolingDays: number
}

const MAX_CIRCLES = 60
const MAX_MEMBERS = 40
const MAX_COMMUNITIES = 15
const MAX_DIRECT = 40
const MAX_COOLING = 8
export const COOLING_DAYS = 45

export function loadMapModel(db: DB, now = Date.now()): MapModel {
  type CircleRow = Omit<MapCircle, 'groups' | 'members'> & { id: number }
  const circleSql = (kinds: string, limit: number) => `
    SELECT c.id, c.key, c.kind, c.name, c.auto_name autoName, c.size, c.known_size knownSize, c.msg_total msgTotal,
           c.msg_out msgOut, c.last_interaction last, c.score
    FROM circle c LEFT JOIN circle_label l ON l.key = c.key
    WHERE c.kind IN (${kinds}) AND COALESCE(l.hidden, 0) = 0 AND c.size > 0
    ORDER BY c.score DESC, c.known_size DESC LIMIT ${limit}`
  const circleRows = db.prepare(circleSql(`'grupos', 'empresa'`, MAX_CIRCLES)).all() as CircleRow[]
  const communityRows = db.prepare(circleSql(`'comunidade'`, MAX_COMMUNITIES)).all() as CircleRow[]

  const groupsStmt = db.prepare(`
    SELECT t.title, COALESCE(t.member_count, 0) members, (SELECT count(*) FROM interaction i WHERE i.thread_id = t.id) msgs
    FROM circle_thread ct JOIN thread t ON t.id = ct.thread_id WHERE ct.circle_id = ? ORDER BY msgs DESC, members DESC LIMIT 12`)
  const membersStmt = db.prepare(`
    SELECT cm.contact_id id, cm.weight, cm.msgs FROM circle_member cm JOIN contact_stats s ON s.contact_id = cm.contact_id
    WHERE cm.circle_id = ? AND s.is_self = 0 ORDER BY cm.weight DESC, s.score DESC LIMIT ${MAX_MEMBERS}`)
  const hydrate = (r: CircleRow, withMembers: boolean): MapCircle => {
    const { id, ...rest } = r
    return { ...rest, groups: groupsStmt.all(id) as MapCircle['groups'], members: withMembers ? (membersStmt.all(id) as MapCircle['members']) : [] }
  }
  const circles = circleRows.map((r) => hydrate(r, true))
  const communities = communityRows.map((r) => hydrate(r, false))

  const direct = db.prepare(`
    SELECT contact_id FROM contact_stats WHERE tier = 'proximo' AND is_self = 0 AND primary_circle_key IS NULL AND COALESCE(person_id, contact_id) = contact_id
    ORDER BY score DESC LIMIT ${MAX_DIRECT}`).pluck().all() as number[]
  const coolingCut = new Date(now - COOLING_DAYS * 86400e3).toISOString()
  const cooling = db.prepare(`
    SELECT contact_id FROM contact_stats WHERE tier = 'proximo' AND is_self = 0 AND last_interaction < ? AND COALESCE(person_id, contact_id) = contact_id
    ORDER BY score DESC LIMIT ${MAX_COOLING}`).pluck().all(coolingCut) as number[]

  // pessoas referenciadas por qualquer seção
  const ids = new Set<number>([...direct, ...cooling])
  for (const c of circles) for (const m of c.members) ids.add(m.id)
  const people: Record<number, MapPerson> = {}
  if (ids.size) {
    const rows = db.prepare(`
      SELECT c.id, COALESCE(c.display_name, c.handle, '—') name, s.tier, s.score, s.msg_total msgTotal, s.msg_out msgOut,
             s.last_interaction last, c.source, COALESCE(s.sources, json_array(c.source)) sources, COALESCE(s.company, c.company) company,
             s.photo_id photoId
      FROM contact c JOIN contact_stats s ON s.contact_id = c.id
      WHERE c.id IN (SELECT value FROM json_each(?))`).all(JSON.stringify([...ids])) as (Omit<MapPerson, 'circles' | 'sources'> & { sources: string })[]
    const visibleKeys = new Set(circles.map((c) => c.key))
    const memberships = db.prepare(`
      SELECT cm.contact_id id, ci.key FROM circle_member cm JOIN circle ci ON ci.id = cm.circle_id
      WHERE cm.contact_id IN (SELECT value FROM json_each(?)) AND ci.kind != 'comunidade' ORDER BY cm.weight DESC`)
      .all(JSON.stringify([...ids])) as { id: number; key: string }[]
    const byPerson = new Map<number, string[]>()
    for (const m of memberships) {
      if (!visibleKeys.has(m.key)) continue
      if (!byPerson.has(m.id)) byPerson.set(m.id, [])
      byPerson.get(m.id)!.push(m.key)
    }
    for (const r of rows) people[r.id] = { ...r, sources: JSON.parse(r.sources) as string[], circles: byPerson.get(r.id) ?? [] }
  }

  const tiers = Object.fromEntries((db.prepare(`SELECT tier, count(*) n FROM contact_stats WHERE is_self = 0 AND COALESCE(person_id, contact_id) = contact_id GROUP BY tier`).all() as { tier: string; n: number }[]).map((r) => [r.tier, r.n]))
  const count = (kinds: string) => db.prepare(`SELECT count(*) FROM circle c LEFT JOIN circle_label l ON l.key = c.key WHERE c.kind IN (${kinds}) AND COALESCE(l.hidden, 0) = 0`).pluck().get() as number
  const self = db.prepare(`SELECT c.display_name FROM contact c JOIN contact_stats s ON s.contact_id = c.id WHERE s.is_self = 1 LIMIT 1`).pluck().get() as string | undefined

  return {
    self: { name: self ?? null },
    totals: { proximo: tiers.proximo ?? 0, conhecido: tiers.conhecido ?? 0, periferia: tiers.periferia ?? 0, circles: count(`'grupos', 'empresa'`), communities: count(`'comunidade'`) },
    circles, communities, people, direct, cooling, coolingDays: COOLING_DAYS,
  }
}
