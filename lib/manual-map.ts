import type { Tier } from '../db/mapping'
import { SECTORS } from '../db/classify'
import type { Person } from './manual-network'
import { COOLING_DAYS, type MapCircle, type MapModel, type MapPerson } from './map-model'
import { layoutRows, type LayoutRow, type PeopleLayout, type PeopleLens } from './people-layout'
import type { ProCompany, ProModel, ProPerson, ProSector } from './pro-model'

// O mapa original (lib/map-model, pro-model, people-layout) alimentado pela rede manual.
// Só entra o que você registrou: nada de mensagens, comunidades, fotos ou pontes inferidas.
// Duas pessoas no mesmo círculo/setor dividem um grupo; isso não diz que elas se conhecem.

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const slug = (s: string) => fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x'

/** Proximidade escrita na ficha -> camada do mapa. Vazio ou desconhecido fica na camada mais distante. */
export function tierOf(closeness: string | null): Tier {
  const c = closeness ? fold(closeness) : ''
  if (c.startsWith('proxim') || c === 'de confianca' || c.startsWith('confian') || c.startsWith('intim')) return 'proximo'
  if (c.startsWith('conhecid')) return 'conhecido'
  return 'periferia'
}

const TIER_SCORE: Record<Tier, number> = { proximo: 3, conhecido: 2, periferia: 1 }

/** Ordem estável dentro de um grupo: mais próximo, depois contato mais recente, depois nome. */
function score(p: Person): number {
  const base = TIER_SCORE[tierOf(p.closeness)] * 10
  if (!p.lastContactAt) return base
  const days = (Date.now() - Date.parse(p.lastContactAt)) / 86400e3
  return base + Math.max(0, 5 - days / 30)
}

export const circleKey = (name: string) => `m:${slug(name)}`
export const companyKey = (name: string) => `m:${slug(name)}`

const SECTOR_BY_LABEL = new Map(Object.entries(SECTORS).map(([k, v]) => [fold(v), k]))
/** Setor escrito na ficha -> chave do mapa. Os rótulos sugeridos viram as chaves do original; o resto ganha uma própria. */
export function sectorKey(label: string): string {
  return SECTOR_BY_LABEL.get(fold(label)) ?? `m:${slug(label)}`
}
const NO_SECTOR = 'outros'

function sectorsOf(people: Person[]) {
  const label = new Map<string, string>()
  for (const p of people) for (const s of p.sectors) {
    const k = sectorKey(s)
    if (!label.has(k)) label.set(k, (SECTORS as Record<string, string>)[k] ?? s.trim())
  }
  return label
}

function byScore(a: Person, b: Person) {
  return score(b) - score(a) || a.name.localeCompare(b.name, 'pt-BR')
}

export function manualMapModel(people: Person[], now = Date.now()): MapModel {
  const sorted = [...people].sort(byScore)
  const circleMembers = new Map<string, { name: string; ids: Person[] }>()
  for (const p of sorted) for (const c of p.circles) {
    const k = circleKey(c)
    const entry = circleMembers.get(k) ?? { name: c.trim(), ids: [] }
    entry.ids.push(p)
    circleMembers.set(k, entry)
  }
  const circles: MapCircle[] = [...circleMembers.entries()].map(([key, { name, ids }]) => {
    const last = ids.map((p) => p.lastContactAt).filter((d): d is string => !!d).sort().at(-1) ?? null
    return {
      key, kind: 'grupos' as const, name, autoName: name, size: ids.length, knownSize: ids.filter((p) => tierOf(p.closeness) !== 'periferia').length,
      msgTotal: 0, msgOut: 0, last, score: ids.reduce((s, p) => s + score(p), 0), groups: [],
      members: ids.map((p) => ({ id: p.id, weight: score(p), msgs: 0 })),
    }
  }).sort((a, b) => b.knownSize - a.knownSize || b.size - a.size || a.name.localeCompare(b.name, 'pt-BR'))

  const out: Record<number, MapPerson> = {}
  for (const p of sorted) {
    out[p.id] = {
      id: p.id, name: p.name, tier: tierOf(p.closeness), score: score(p), msgTotal: 0, msgOut: 0, last: p.lastContactAt,
      source: 'manual', sources: p.linkedinUrl ? ['manual', 'linkedin'] : ['manual'], company: p.company, photoId: null,
      circles: p.circles.map(circleKey).filter((k, i, a) => a.indexOf(k) === i),
    }
  }
  // sem círculo nenhum: todo mundo aparece em "direto" (na rede manual não há limite de 'próximo')
  const direct = sorted.filter((p) => p.circles.length === 0).map((p) => p.id)
  const cut = now - COOLING_DAYS * 86400e3
  const cooling = sorted.filter((p) => tierOf(p.closeness) === 'proximo' && p.lastContactAt && Date.parse(p.lastContactAt) < cut).map((p) => p.id)

  const count = (t: Tier) => sorted.filter((p) => tierOf(p.closeness) === t).length
  return {
    self: { name: null },
    totals: { proximo: count('proximo'), conhecido: count('conhecido'), periferia: count('periferia'), circles: circles.length, communities: 0 },
    circles, communities: [], people: out, direct, cooling, coolingDays: COOLING_DAYS,
  }
}

const DECISION_EXPERIENCE = new Set(['lideranca', 'fundador', 'fundadora', 'c-level', 'diretoria', 'socio', 'socia'])

export function manualProModel(people: Person[]): ProModel {
  const sorted = [...people].sort(byScore)
  const sectorLabel = sectorsOf(sorted)
  const toPro = (p: Person): ProPerson => ({
    id: p.id, name: p.name, tier: tierOf(p.closeness), photoId: null, position: p.role, company: p.company,
    companyKey: p.company?.trim() ? companyKey(p.company) : null, seniority: null, score: score(p),
  })
  const proPeople: Record<number, ProPerson> = {}
  for (const p of sorted) proPeople[p.id] = toPro(p)

  // empresa -> setor: o setor mais comum entre quem trabalha lá
  const companies = new Map<string, { name: string; people: Person[] }>()
  for (const p of sorted) {
    const name = p.company?.trim()
    if (!name) continue
    const k = companyKey(name)
    const c = companies.get(k) ?? { name, people: [] }
    c.people.push(p)
    companies.set(k, c)
  }
  const isDecision = (p: Person) => !!p.experience && DECISION_EXPERIENCE.has(fold(p.experience))
  const bySector = new Map<string, ProCompany[]>()
  for (const [key, c] of companies) {
    const votes = new Map<string, number>()
    for (const p of c.people) for (const s of p.sectors) votes.set(sectorKey(s), (votes.get(sectorKey(s)) ?? 0) + 1)
    const sector = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? NO_SECTOR
    const close = c.people.filter((p) => tierOf(p.closeness) === 'proximo').length
    const known = c.people.filter((p) => tierOf(p.closeness) !== 'periferia').length
    const best = close ? 'proximo' : known ? 'conhecido' : 'periferia'
    const company: ProCompany = {
      key, name: c.name, sector, subsector: null, people: c.people.length, known, close, decisionMakers: c.people.filter(isDecision).length,
      bestTier: best, score: c.people.reduce((s, p) => s + score(p), 0), logoFile: null, domain: null,
      top: c.people.slice(0, 3).map((p) => ({ id: p.id, name: p.name, photoId: null, tier: tierOf(p.closeness) })),
    }
    bySector.set(sector, [...(bySector.get(sector) ?? []), company])
  }
  for (const list of bySector.values()) list.sort((a, b) => b.close - a.close || b.known - a.known || b.people - a.people || a.name.localeCompare(b.name, 'pt-BR'))

  // pessoas por setor (cada setor conta a pessoa uma vez)
  const stats = new Map<string, { people: number; known: number }>()
  for (const p of sorted) {
    const keys = p.sectors.length ? [...new Set(p.sectors.map(sectorKey))] : [NO_SECTOR]
    for (const k of keys) {
      const s = stats.get(k) ?? { people: 0, known: 0 }
      s.people++
      if (tierOf(p.closeness) !== 'periferia') s.known++
      stats.set(k, s)
    }
  }
  const sectors: ProSector[] = [...new Set([...stats.keys(), ...bySector.keys()])].map((k) => {
    const list = bySector.get(k) ?? []
    const st = stats.get(k) ?? { people: 0, known: 0 }
    return { key: k as ProSector['key'], label: k === NO_SECTOR ? 'Sem setor' : sectorLabel.get(k) ?? k, people: st.people, known: st.known, companies: list, totalCompanies: list.length }
  }).filter((s) => s.companies.length > 0)
    .sort((a, b) => (a.key === NO_SECTOR ? 1 : 0) - (b.key === NO_SECTOR ? 1 : 0) || b.known - a.known || b.people - a.people)

  const decisionMakers = sorted.filter(isDecision).map(toPro)
  return {
    sectors, decisionMakers, people: proPeople,
    totals: { companies: companies.size, decisionMakers: decisionMakers.length, classified: sorted.filter((p) => p.sectors.length > 0).length },
  }
}

/** Modo Expandida: todo mundo em grupos (círculo -> empresa -> setor -> proximidade), sem limite mínimo de tamanho. */
export function manualPeopleLayout(people: Person[], lens: PeopleLens): PeopleLayout {
  const tiers = new Set<Tier>(lens === 'proximo' ? ['proximo'] : lens === 'conhecido' ? ['proximo', 'conhecido'] : ['proximo', 'conhecido', 'periferia'])
  const circleName = new Map<string, string>()
  const companyName = new Map<string, string>()
  const sectorName = new Map<string, string>()
  const rows: LayoutRow[] = []
  for (const p of [...people].sort(byScore)) {
    const tier = tierOf(p.closeness)
    if (!tiers.has(tier)) continue
    const circle = p.circles[0]?.trim() ? circleKey(p.circles[0]) : null
    if (circle && !circleName.has(circle)) circleName.set(circle, p.circles[0].trim())
    const company = p.company?.trim() ? companyKey(p.company) : null
    if (company && !companyName.has(company)) companyName.set(company, p.company!.trim())
    const sector = p.sectors[0]?.trim() ? sectorKey(p.sectors[0]) : null
    if (sector && sector !== NO_SECTOR && !sectorName.has(sector)) sectorName.set(sector, (SECTORS as Record<string, string>)[sector] ?? p.sectors[0].trim())
    rows.push({ id: p.id, name: p.name, tier, score: score(p), photo: null, circle, company, sector, source: 'manual' })
  }
  return layoutRows(rows, { circleName, companyName, sectorName, minGroup: 1, restName: { periferia: 'Distantes ou sem proximidade' } })
}
