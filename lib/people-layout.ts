import type { DB } from '../db'
import { SECTORS } from '../db/classify'
import { toneFor } from './map-graph'

// Modo Pessoas do mapa: todo mundo, em clusters ligados a você (estilo do mapa mental).
//  - cada grupo (círculo principal da pessoa ou empresa) vira um cluster: rótulo no meio, pessoas em volta
//    (girassol: quem tem mais relação fica mais perto do rótulo)
//  - sem grupo: "outros próximos", "outros conhecidos", "periferia"
//  - clusters com mais próximos ficam mais perto de você; nenhum se sobrepõe
// Calculado no servidor (determinístico, sem simulação) e guardado em cache até os dados mudarem.

export type PeopleLens = 'proximo' | 'conhecido' | 'todos'
const TIERS = ['proximo', 'conhecido', 'periferia'] as const

export type PeopleCluster = {
  key: string; kind: 'circle' | 'company' | 'rest'; name: string; x: number; y: number; R: number; tone: string
  count: number; close: number
}
export type PeopleLayout = {
  /** por pessoa, em arrays paralelos (JSON enxuto: com a periferia são ~20 mil) */
  ids: number[]; x: number[]; y: number[]; r: number[]; tier: number[]; photo: number[]; names: string[]; cluster: number[]
  clusters: PeopleCluster[]
  you: number
  extent: number
}

export type LayoutRow = { id: number; name: string | null; tier: string; score: number; photo: number | null; circle: string | null; company: string | null; sector: string | null; source: string }

const cache = new Map<string, PeopleLayout>()

function version(db: DB): string {
  return [
    db.prepare(`SELECT max(imported_at) FROM source_import`).pluck().get(),
    db.prepare(`SELECT count(*) || ':' || COALESCE(max(decided_at), '') FROM match_decision`).pluck().get(),
    db.prepare(`SELECT count(*) || ':' || COALESCE(sum(tier = 'proximo'), 0) FROM contact_stats`).pluck().get(),
    db.prepare(`SELECT count(*) || ':' || COALESCE(group_concat(COALESCE(name, '') || hidden), '') FROM circle_label`).pluck().get(),
  ].join('|')
}

export function peopleLayout(db: DB, lens: PeopleLens): PeopleLayout {
  const key = `${lens}|${version(db)}`
  const hit = cache.get(key)
  if (hit) return hit
  const layout = compute(db, lens)
  if (cache.size > 6) cache.clear()
  cache.set(key, layout)
  return layout
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5))
const YOU_R = 46
const LABEL_R = 34 // espaço do rótulo no meio do cluster

function compute(db: DB, lens: PeopleLens): PeopleLayout {
  const tiers = lens === 'proximo' ? ['proximo'] : lens === 'conhecido' ? ['proximo', 'conhecido'] : [...TIERS]
  const rows = db.prepare(`
    SELECT c.id, c.display_name name, s.tier, s.score, s.photo_id photo, s.primary_circle_key circle, s.company_key company, s.sector, c.source
    FROM contact c JOIN contact_stats s ON s.contact_id = c.id
    WHERE s.is_self = 0 AND COALESCE(s.person_id, c.id) = c.id AND s.tier IN (${tiers.map(() => '?').join(',')})`).all(...tiers) as LayoutRow[]

  const circleName = new Map((db.prepare(`SELECT ci.key, COALESCE(l.name, ci.name) name, COALESCE(l.hidden, 0) hidden FROM circle ci LEFT JOIN circle_label l ON l.key = ci.key`).all() as { key: string; name: string; hidden: number }[])
    .filter((c) => !c.hidden).map((c) => [c.key, c.name]))
  const companyName = new Map((db.prepare(`SELECT key, name FROM company`).all() as { key: string; name: string }[]).map((c) => [c.key, c.name]))
  return layoutRows(rows, { circleName, companyName })
}

/** Nomes dos grupos e o tamanho mínimo de um círculo/empresa para virar cluster próprio. */
export type LayoutNames = {
  circleName: Map<string, string>
  companyName: Map<string, string>
  /** setor -> rótulo; padrão: setores do classificador */
  sectorName?: Map<string, string>
  /** padrão 5 (rede importada); a rede manual usa 1 */
  minGroup?: number
  /** rótulos de "Outros próximos" / "Outros conhecidos" / "Periferia" */
  restName?: Partial<Record<string, string>>
}

/** Layout puro (sem banco): usado pela rede importada e pela rede manual. */
export function layoutRows(rows: LayoutRow[], names: LayoutNames): PeopleLayout {
  const { circleName, companyName } = names
  const sectorName = names.sectorName ?? new Map(Object.entries(SECTORS).filter(([k]) => k !== 'outros'))
  const MIN = names.minGroup ?? 5
  type Row = LayoutRow

  // tamanho da bolinha: camada + score dentro da camada
  const maxScore = new Map<string, number>()
  for (const r of rows) maxScore.set(r.tier, Math.max(maxScore.get(r.tier) ?? 1, r.score ?? 0))
  const SIZE: Record<string, [number, number]> = { proximo: [8, 13], conhecido: [5, 7], periferia: [2.6, 2.6] }
  const radiusOf = (r: Row) => {
    const [lo, hi] = SIZE[r.tier] ?? [3, 3]
    return lo + (hi - lo) * Math.sqrt(Math.max(0, r.score ?? 0) / (maxScore.get(r.tier) ?? 1))
  }

  // ── grupos ────────────────────────────────────────────────────────────────
  // círculo -> empresa (5+) -> setor -> por onde você conhece (fonte) -> "outros" da camada
  const SOURCE_NAME: Record<string, string> = { whatsapp: 'Pelo WhatsApp', instagram: 'Pelo Instagram', vcard: 'Da sua agenda', google: 'Do Gmail e da Agenda', linkedin: 'Do LinkedIn', granola: 'Das reuniões do Granola', imessage: 'Pelo iMessage', calls: 'Pelas ligações', telegram: 'Pelo Telegram', messenger: 'Pelo Messenger', macmail: 'Pelo email', maccal: 'Da sua agenda do Mac', fireflies: 'Das reuniões do Fireflies', fathom: 'Das reuniões do Fathom', outlook: 'Do Outlook' }
  const groups = new Map<string, Row[]>()
  const push = (k: string, r: Row) => { const l = groups.get(k); if (l) l.push(r); else groups.set(k, [r]) }
  const companyCount = new Map<string, number>()
  for (const r of rows) if (r.company && companyName.has(r.company)) companyCount.set(r.company, (companyCount.get(r.company) ?? 0) + 1)
  // periferia nunca se mistura com quem você conhece: vai pra clusters próprios (e fica longe)
  const fallback = (r: Row) => (r.tier === 'periferia' ? (SOURCE_NAME[r.source] ? `p:${r.source}` : 'r:periferia')
    : r.sector && sectorName.has(r.sector) ? `s:${r.sector}` : SOURCE_NAME[r.source] ? `f:${r.source}` : `r:${r.tier}`)
  for (const r of rows) {
    if (r.circle && circleName.has(r.circle)) push(`c:${r.circle}`, r)
    else if (r.company && (companyCount.get(r.company) ?? 0) >= MIN) push(`e:${r.company}`, r)
    else push(fallback(r), r)
  }
  // círculo pequeno demais: a pessoa vai pra empresa ou pro grupo de reserva dela
  for (const [k, rs] of [...groups]) {
    if (!k.startsWith('c:') || rs.length >= MIN) continue
    groups.delete(k)
    for (const r of rs) push(r.company && (companyCount.get(r.company) ?? 0) >= MIN ? `e:${r.company}` : fallback(r), r)
  }
  // empresa que ficou pequena (quem é de lá já estava num círculo): reserva também
  for (const [k, rs] of [...groups]) {
    if (!k.startsWith('e:') || rs.length >= MIN) continue
    groups.delete(k)
    for (const r of rs) push(fallback(r), r)
  }
  const REST_NAME: Record<string, string> = { proximo: 'Outros próximos', conhecido: 'Outros conhecidos', periferia: 'Periferia', ...names.restName }

  // ── cada cluster: girassol em volta do rótulo (mais relação = mais perto) ───
  type Local = { rows: Row[]; dx: number[]; dy: number[]; rr: number[]; R: number }
  const locals = new Map<string, Local>()
  for (const [k, rs] of groups) {
    rs.sort((a, b) => TIERS.indexOf(a.tier as (typeof TIERS)[number]) - TIERS.indexOf(b.tier as (typeof TIERS)[number]) || (b.score ?? 0) - (a.score ?? 0))
    const gap = rs.length > 2000 ? 1.4 : 3
    let area = LABEL_R * LABEL_R
    const L: Local = { rows: rs, dx: [], dy: [], rr: [], R: LABEL_R }
    rs.forEach((r, i) => {
      const rr = radiusOf(r)
      area += (rr + gap) ** 2 * 1.15
      const d = Math.sqrt(area)
      const a = i * GOLDEN
      L.dx.push(Math.cos(a) * d); L.dy.push(Math.sin(a) * d); L.rr.push(rr)
      L.R = Math.max(L.R, d + rr)
    })
    locals.set(k, L)
  }

  // ── clusters em volta de você: mais próximos = mais perto; sem sobrepor ──────
  const closeness = (rs: Row[]) => rs.reduce((s, r) => s + (r.tier === 'proximo' ? 10 : r.tier === 'conhecido' ? 1 : 0.02), 0)
  const order = [...groups.keys()].sort((a, b) => closeness(groups.get(b)!) - closeness(groups.get(a)!))
  const placed: { x: number; y: number; R: number }[] = [{ x: 0, y: 0, R: YOU_R + 30 }]
  const pos = new Map<string, { x: number; y: number }>()
  const GAP = 26
  let start = 0
  for (const k of order) {
    const R = locals.get(k)!.R
    let found: { x: number; y: number } | null = null
    // anda pra fora a partir de você, começando num ângulo que gira a cada cluster (espalha pela volta)
    for (let d = YOU_R + 60 + R; !found; d += Math.max(12, R * 0.25)) {
      const steps = Math.max(12, Math.ceil((2 * Math.PI * d) / Math.max(30, R * 0.6)))
      for (let s = 0; s < steps; s++) {
        const a = start + (s % 2 ? 1 : -1) * Math.ceil(s / 2) * ((2 * Math.PI) / steps)
        const x = Math.cos(a) * d, y = Math.sin(a) * d
        if (placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.R + R + GAP)) { found = { x, y }; break }
      }
    }
    placed.push({ ...found, R })
    pos.set(k, found)
    start += GOLDEN * 2.3
  }

  // ── saída ──────────────────────────────────────────────────────────────────
  const out: PeopleLayout = { ids: [], x: [], y: [], r: [], tier: [], photo: [], names: [], cluster: [], clusters: [], you: YOU_R, extent: 0 }
  for (const k of order) {
    const L = locals.get(k)!, p = pos.get(k)!
    const ci = out.clusters.length
    const kind = k.startsWith('c:') ? 'circle' : k.startsWith('e:') ? 'company' : 'rest'
    const id = k.slice(2)
    const name = k.startsWith('c:') ? circleName.get(id)! : k.startsWith('e:') ? companyName.get(id)!
      : k.startsWith('s:') ? sectorName.get(id)! : k.startsWith('f:') ? SOURCE_NAME[id]
      : k.startsWith('p:') ? `Periferia · ${SOURCE_NAME[id].replace(/^(Pelo|Do|Da sua|Dos?) /, '')}` : REST_NAME[id]
    out.clusters.push({
      key: id, kind, name,
      x: Math.round(p.x), y: Math.round(p.y), R: Math.round(L.R), tone: k.startsWith('r:') || k.startsWith('f:') || k.startsWith('p:') ? '#7C8590' : toneFor(k),
      count: L.rows.length, close: L.rows.filter((r) => r.tier === 'proximo').length,
    })
    L.rows.forEach((r, i) => {
      out.ids.push(r.id)
      out.x.push(Math.round((p.x + L.dx[i]) * 10) / 10)
      out.y.push(Math.round((p.y + L.dy[i]) * 10) / 10)
      out.r.push(Math.round(L.rr[i] * 10) / 10)
      out.tier.push(TIERS.indexOf(r.tier as (typeof TIERS)[number]))
      out.photo.push(r.photo ?? 0)
      out.names.push(r.name ?? '—')
      out.cluster.push(ci)
    })
    out.extent = Math.max(out.extent, Math.hypot(p.x, p.y) + L.R)
  }
  out.extent = Math.round(out.extent)
  return out
}
