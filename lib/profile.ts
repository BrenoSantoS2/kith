import type { DB } from '../db'
import { SECTORS } from '../db/classify'
import { placeForPhone, type Place } from './geo'
import { getSetting } from './settings'

// Página de perfil: você, o tamanho da rede e o atlas (onde as pessoas estão).

export type OwnProfile = {
  name: string | null; headline: string | null; summary: string | null; industry: string | null; location: string | null; websites: string | null
  positions: { company: string | null; title: string | null; location: string | null; started: string | null; finished: string | null }[]
}

export type AtlasPerson = {
  id: number; name: string; photoId: number | null; tier: string; company: string | null; position: string | null
  sources: string[]; circles: string[]; place: Place | null; msgTotal: number
}

export type ProfileModel = {
  self: { id: number | null; name: string | null; photoId: number | null }
  linkedin: OwnProfile | null
  stats: { proximo: number; conhecido: number; companies: number; circles: number; sources: Record<string, number> }
  sectors: { key: string; label: string; n: number }[]
  people: AtlasPerson[]
  circles: { key: string; name: string; n: number }[]
}

export function loadProfile(db: DB): ProfileModel {
  const self = db.prepare(`SELECT c.id, c.display_name name, s.photo_id photoId FROM contact c JOIN contact_stats s ON s.contact_id = c.id WHERE s.is_self = 1 ORDER BY c.source = 'whatsapp' DESC LIMIT 1`).get() as ProfileModel['self'] | undefined
  let linkedin: OwnProfile | null = null
  try { linkedin = JSON.parse(getSetting(db, 'linkedin_profile') ?? 'null') } catch { /* ignora */ }

  // pessoas (próximos e conhecidos), uma por pessoa unificada, com o primeiro telefone que der lugar
  const rows = db.prepare(`
    SELECT c.id, COALESCE(c.display_name, '—') name, s.photo_id photoId, s.tier, COALESCE(s.company, c.company) company, COALESCE(s.position, c.position) position,
      COALESCE(s.sources, json_array(c.source)) sources, COALESCE(s.msg_total, 0) msgTotal,
      (SELECT json_group_array(COALESCE(p.e164, p.raw)) FROM contact_phone p JOIN contact_stats x ON x.contact_id = p.contact_id WHERE COALESCE(x.person_id, x.contact_id) = c.id) phones
    FROM contact c JOIN contact_stats s ON s.contact_id = c.id
    WHERE s.is_self = 0 AND COALESCE(s.person_id, c.id) = c.id AND s.tier IN ('proximo', 'conhecido')
    ORDER BY s.score DESC`).all() as (Omit<AtlasPerson, 'sources' | 'circles' | 'place'> & { sources: string; phones: string })[]
  const json = <T,>(s: string | null, f: T): T => { try { return s ? (JSON.parse(s) as T) : f } catch { return f } }
  // círculos (grupos pequenos e empresas) de cada pessoa unificada
  const circleNames = new Map((db.prepare(`SELECT ci.key, COALESCE(l.name, ci.name) name FROM circle ci LEFT JOIN circle_label l ON l.key = ci.key WHERE ci.kind != 'comunidade' AND COALESCE(l.hidden, 0) = 0`).all() as { key: string; name: string }[]).map((c) => [c.key, c.name]))
  const circlesOf = new Map<number, string[]>()
  for (const r of db.prepare(`SELECT DISTINCT COALESCE(s.person_id, cm.contact_id) pid, ci.key FROM circle_member cm JOIN circle ci ON ci.id = cm.circle_id JOIN contact_stats s ON s.contact_id = cm.contact_id WHERE ci.kind != 'comunidade'`).all() as { pid: number; key: string }[]) {
    if (!circleNames.has(r.key)) continue
    const l = circlesOf.get(r.pid) ?? []
    l.push(r.key)
    circlesOf.set(r.pid, l)
  }
  const people: AtlasPerson[] = rows.map(({ phones, sources, ...r }) => {
    let place: Place | null = null
    for (const ph of json<string[]>(phones, [])) { place = placeForPhone(ph); if (place) break }
    return { ...r, sources: json(sources, [] as string[]), circles: circlesOf.get(r.id) ?? [], place }
  })

  // círculos com mais gente no mapa
  const circleCount = new Map<string, number>()
  for (const p of people) if (p.place) for (const k of p.circles) if (circleNames.has(k)) circleCount.set(k, (circleCount.get(k) ?? 0) + 1)
  const circles = [...circleCount.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([key, n]) => ({ key, name: circleNames.get(key)!, n }))

  const tiers = Object.fromEntries((db.prepare(`SELECT tier, count(*) n FROM contact_stats WHERE is_self = 0 AND COALESCE(person_id, contact_id) = contact_id GROUP BY tier`).all() as { tier: string; n: number }[]).map((r) => [r.tier, r.n]))
  const sources: Record<string, number> = {}
  for (const p of people) for (const s of p.sources) sources[s] = (sources[s] ?? 0) + 1
  const sectors = (db.prepare(`SELECT sector key, count(*) n FROM contact_stats WHERE is_self = 0 AND COALESCE(person_id, contact_id) = contact_id AND tier IN ('proximo', 'conhecido') AND sector IS NOT NULL AND sector != 'outros' GROUP BY sector ORDER BY n DESC LIMIT 6`).all() as { key: string; n: number }[])
    .map((s) => ({ ...s, label: SECTORS[s.key as keyof typeof SECTORS] ?? s.key }))

  return {
    self: self ?? { id: null, name: null, photoId: null },
    linkedin,
    stats: {
      proximo: tiers.proximo ?? 0, conhecido: tiers.conhecido ?? 0,
      companies: db.prepare(`SELECT count(*) FROM company WHERE known > 0`).pluck().get() as number,
      circles: circleNames.size, sources,
    },
    sectors, people, circles,
  }
}
