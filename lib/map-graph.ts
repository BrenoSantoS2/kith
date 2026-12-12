import type { Edge, Node } from '@xyflow/react'
import type { Tier } from './taxonomy'
import type { MapCircle, MapModel, MapPerson } from './map-model'

// Modelo -> grafo do React Flow, com layout determinístico de mapa mental:
//
//                       ┌ Esfriando ┐
//                       │ Ana       │
//                       │ Bruno     │
//                       └───────────┘
//   ┌ Conversas diretas ┐             ┌ Família ─────┐ ┌ Faculdade ──┐
//   │ Caio   Duda       │ ── [Você] ──│ Mãe   Tio    │ │ ...         │
//   └───────────────────┘             ├ Trabalho ────┤ └─────────────┘
//                                     └──────────────┘
//                 ┌ Comunidades ─────────────────────────┐
//                 │ Condomínio · Evento X · Turma 2019    │
//                 └───────────────────────────────────────┘
//
// Cada pessoa aparece UMA vez (no círculo onde pesa mais, ou em Esfriando/Diretas).
// Se ela também está em outro círculo visível, uma ponte tracejada liga o card àquele
// círculo: é assim que dá pra ver quem conecta mundos diferentes.
// Todo card tem tamanho fixo calculado aqui, então o layout nunca se sobrepõe.

export type Lens = 'proximo' | 'conhecido' | 'todos'

export type MapMode = 'pro' | 'social' | 'pessoas'

export type MapOptions = {
  /** mapa = canvas; lista = a mesma estrutura em lista */
  view: 'mapa' | 'lista'
  /** pro = setores/empresas/decisores; social = círculos dos grupos; pessoas = todo mundo em anéis (canvas) */
  mode: MapMode
  lens: Lens
  showDirect: boolean
  showCooling: boolean
  showCommunities: boolean
  showCompanies: boolean
}

export const DEFAULT_OPTIONS: MapOptions = {
  view: 'mapa',
  mode: 'pro',
  lens: 'todos', showDirect: true, showCooling: true, showCommunities: true, showCompanies: true,
}

export const LAYOUT = {
  you: { width: 300, height: 116 },
  gapFromYou: 170,
  pad: 18,
  head: 50,
  sectionGap: 30,
  columnGap: 48,
  cardGap: 12,
  columnMaxHeight: 2000,
  person: { width: 224, height: 62 },
  perSection: 12,
  direct: { max: 60 },
  topGap: 90,
  community: { width: 240, height: 72, perRow: 5 },
  bottomGap: 120,
  maxBridgesPerPerson: 4,
} as const

/** Paleta discreta (pouco saturada) só pra identificar círculos no mapa. */
const TONES = ['#5F7F99', '#6E9277', '#A5805F', '#8C7BA8', '#8F8F6A', '#5E8C8C', '#A87A86', '#7C8590']
export function toneFor(key: string): string {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0
  return TONES[h % TONES.length]
}
export const NEUTRAL_TONE = '#5B6168'

const TIERS: Record<Lens, Tier[]> = { proximo: ['proximo'], conhecido: ['proximo', 'conhecido'], todos: ['proximo', 'conhecido', 'periferia'] }

export type YouData = { kind: 'you'; name: string | null; proximo: number; conhecido: number; circles: number }
export type PersonData = {
  kind: 'person'; id: number; name: string; tier: Tier; msgTotal: number; msgOut: number; last: string | null
  circles: number; tone: string; photoId: number | null; coolingDays: number | null; company: string | null; linkedin: boolean
}
export type MoreData = { kind: 'more'; circleKey: string; count: number; tone: string }
export type SectionRole = 'circle' | 'direct' | 'cooling' | 'communities' | 'sector' | 'decision'
export type SectionData = {
  kind: 'section'; role: SectionRole; label: string; count: number; caption: string | null; tone: string
  circleKey: string | null; circleKind: MapCircle['kind'] | null
  sectorKey?: string
}
export type CommunityData = { kind: 'community'; key: string; name: string; size: number; knownSize: number; msgs: number }
export type CompanyData = {
  kind: 'company'; key: string; name: string; subsector: string | null; people: number; close: number; decisionMakers: number
  bestTier: string; tone: string; top: { id: number; name: string; photoId: number | null; tier: string }[]
  logoFile: string | null; domain: string | null
}
export type MoreCompaniesData = { kind: 'moreCompanies'; sector: string; count: number; tone: string }

export type YouNode = Node<YouData, 'you'>
export type PersonNode = Node<PersonData, 'person'>
export type MoreNode = Node<MoreData, 'more'>
export type SectionNode = Node<SectionData, 'section'>
export type CommunityNode = Node<CommunityData, 'community'>
export type CompanyNode = Node<CompanyData, 'company'>
export type MoreCompaniesNode = Node<MoreCompaniesData, 'moreCompanies'>
export type MapNode = YouNode | PersonNode | MoreNode | SectionNode | CommunityNode | CompanyNode | MoreCompaniesNode

export type MapEdgeKind = 'branch' | 'bridge' | 'community'
export type MapEdgeData = { kind: MapEdgeKind; color: string; focus?: 'lit' | 'dim' | null }
export type MapEdge = Edge<MapEdgeData, 'floating'>

export type MapGraph = { nodes: MapNode[]; edges: MapEdge[]; hiddenCircles: number }

export type MapSelection =
  | { kind: 'person'; id: number }
  | { kind: 'circle'; key: string }
  | { kind: 'company'; key: string }
  | { kind: 'sector'; key: string }

export const YOU_ID = 'you'
export const personNodeId = (id: number) => `p:${id}`
export const sectionNodeId = (key: string) => `s:${key}`
export const communityNodeId = (key: string) => `c:${key}`
export const companyNodeId = (key: string) => `co:${key}`
export const sectorNodeId = (key: string) => `s:~sector:${key}`

export function nodeIdForSelection(sel: MapSelection | null): string | null {
  if (!sel) return null
  if (sel.kind === 'person') return personNodeId(sel.id)
  if (sel.kind === 'company') return companyNodeId(sel.key)
  if (sel.kind === 'sector') return sectorNodeId(sel.key)
  return sel.key.startsWith('c:') ? communityNodeId(sel.key) : sectionNodeId(sel.key)
}

export function selectionForNode(node: MapNode): MapSelection | null {
  const d = node.data
  if (d.kind === 'person') return { kind: 'person', id: d.id }
  if (d.kind === 'more') return { kind: 'circle', key: d.circleKey }
  if (d.kind === 'community') return { kind: 'circle', key: d.key }
  if (d.kind === 'section' && d.circleKey) return { kind: 'circle', key: d.circleKey }
  if (d.kind === 'section' && d.sectorKey) return { kind: 'sector', key: d.sectorKey }
  if (d.kind === 'company') return { kind: 'company', key: d.key }
  if (d.kind === 'moreCompanies') return { kind: 'sector', key: d.sector }
  return null
}

function columnsFor(n: number): number {
  if (n <= 4) return 1
  if (n <= 10) return 2
  return 3
}

function daysSince(iso: string | null, now: number): number | null {
  return iso ? Math.floor((now - Date.parse(iso)) / 86400e3) : null
}

type Box = { width: number; height: number }
function gridBox(cards: number, cols: number): Box {
  const L = LAYOUT
  if (cards === 0) return { width: L.person.width + 2 * L.pad, height: L.head + 6 }
  const rows = Math.ceil(cards / cols)
  return {
    width: cols * L.person.width + (cols - 1) * L.cardGap + 2 * L.pad,
    height: L.head + rows * L.person.height + (rows - 1) * L.cardGap + L.pad,
  }
}
function gridPos(i: number, cols: number) {
  const L = LAYOUT
  return { x: L.pad + (i % cols) * (L.person.width + L.cardGap), y: L.head + Math.floor(i / cols) * (L.person.height + L.cardGap) }
}

export function buildMapGraph(model: MapModel, options: MapOptions = DEFAULT_OPTIONS, now = Date.now()): MapGraph {
  const L = LAYOUT
  const nodes: MapNode[] = []
  const edges: MapEdge[] = []
  const allowed = new Set(TIERS[options.lens])
  const visible = (id: number): MapPerson | null => {
    const p = model.people[id]
    return p && allowed.has(p.tier) ? p : null
  }

  const circlesAll = model.circles.filter((c) => c.kind === 'grupos' || (c.kind === 'empresa' && options.showCompanies))
  // todos os círculos: passando de ~60 não entra ninguém novo (cada pessoa aparece uma vez só)
  const circles = circlesAll
  const circleKeys = new Set(circles.map((c) => c.key))
  const toneOf = new Map(circles.map((c) => [c.key, toneFor(c.key)]))

  nodes.push({
    id: YOU_ID, type: 'you', position: { x: -L.you.width / 2, y: -L.you.height / 2 }, width: L.you.width, height: L.you.height, zIndex: 1000,
    data: { kind: 'you', name: model.self.name, proximo: model.totals.proximo, conhecido: model.totals.conhecido, circles: model.totals.circles },
  })

  const placed = new Set<number>()
  const personCard = (p: MapPerson, parentId: string, pos: { x: number; y: number }, tone: string, cooling = false): PersonNode => ({
    id: personNodeId(p.id), type: 'person', parentId, extent: 'parent', position: pos, width: L.person.width, height: L.person.height,
    data: {
      kind: 'person', id: p.id, name: p.name, tier: p.tier, msgTotal: p.msgTotal, msgOut: p.msgOut, last: p.last,
      circles: p.circles.length, tone, photoId: p.photoId, coolingDays: cooling ? daysSince(p.last, now) : null,
      company: p.company, linkedin: p.sources.includes('linkedin'),
    },
  })
  const section = (id: string, pos: { x: number; y: number }, box: Box, data: SectionData): SectionNode =>
    ({ id, type: 'section', position: pos, width: box.width, height: box.height, selectable: false, data })

  let top = -L.you.height / 2
  let bottom = L.you.height / 2

  // ── Em cima: esfriando (coluna estreita no corredor acima de você) ───────
  if (options.showCooling) {
    const people = model.cooling.map(visible).filter((p): p is MapPerson => !!p)
    if (people.length) {
      const box = gridBox(people.length, 1)
      const y = -L.you.height / 2 - L.topGap - box.height
      const id = sectionNodeId('~cooling')
      nodes.push(section(id, { x: -box.width / 2, y }, box, {
        kind: 'section', role: 'cooling', label: 'Esfriando', count: people.length, caption: `sem falar há ${model.coolingDays}+ dias`,
        tone: NEUTRAL_TONE, circleKey: null, circleKind: null,
      }))
      people.forEach((p, i) => { nodes.push(personCard(p, id, gridPos(i, 1), toneOf.get(p.circles[0]) ?? NEUTRAL_TONE, true)); placed.add(p.id) })
      edges.push({ id: `b:${id}`, type: 'floating', source: YOU_ID, target: id, data: { kind: 'branch', color: NEUTRAL_TONE } })
      top = Math.min(top, y)
    }
  }

  // ── Esquerda: quem ainda não tem círculo na ficha ────────────────────────
  if (options.showDirect) {
    const people = model.direct.map(visible).filter((p): p is MapPerson => !!p && !placed.has(p.id)).slice(0, L.direct.max)
    if (people.length) {
      const cols = people.length > 8 ? 2 : 1
      const box = gridBox(people.length, cols)
      const id = sectionNodeId('~direct')
      const y = -box.height / 2
      nodes.push(section(id, { x: -L.you.width / 2 - L.gapFromYou - box.width, y }, box, {
        kind: 'section', role: 'direct', label: 'Sem círculo', count: people.length,
        caption: model.direct.length > people.length ? `top ${people.length} de ${model.direct.length}` : 'ainda sem círculo na ficha',
        tone: NEUTRAL_TONE, circleKey: null, circleKind: null,
      }))
      people.forEach((p, i) => { nodes.push(personCard(p, id, gridPos(i, cols), NEUTRAL_TONE)); placed.add(p.id) })
      edges.push({ id: `b:${id}`, type: 'floating', source: YOU_ID, target: id, data: { kind: 'branch', color: NEUTRAL_TONE } })
      top = Math.min(top, y)
      bottom = Math.max(bottom, y + box.height)
    }
  }

  // ── Direita: círculos, cada pessoa no primeiro (mais forte) em que couber ─
  // Casa de cada pessoa = o círculo visível onde ela pesa mais (p.circles vem ordenado por peso).
  // 1ª passada: cada círculo recebe quem é de casa; 2ª: quem ficou de fora (casa lotada) ocupa vagas.
  type Sec = { c: MapCircle; shown: MapPerson[]; more: number; cols: number; box: Box }
  const homeOf = (p: MapPerson) => p.circles.find((k) => circleKeys.has(k))
  const candidatesOf = new Map(circles.map((c) => [c.key, c.members.map((m) => visible(m.id)).filter((p): p is MapPerson => !!p)]))
  const shownOf = new Map(circles.map((c) => [c.key, [] as MapPerson[]]))
  for (const c of circles) {
    for (const p of candidatesOf.get(c.key)!) {
      if (shownOf.get(c.key)!.length >= L.perSection) break
      if (!placed.has(p.id) && homeOf(p) === c.key) { shownOf.get(c.key)!.push(p); placed.add(p.id) }
    }
  }
  for (const c of circles) {
    for (const p of candidatesOf.get(c.key)!) {
      if (shownOf.get(c.key)!.length >= L.perSection) break
      if (!placed.has(p.id)) { shownOf.get(c.key)!.push(p); placed.add(p.id) }
    }
  }
  const secs: Sec[] = circles.map((c) => {
    const candidates = candidatesOf.get(c.key)!
    const shown = shownOf.get(c.key)!
    const elsewhere = candidates.filter((p) => !shown.includes(p)).filter((p) => placed.has(p.id)).length
    const total = options.lens === 'todos' ? c.size : options.lens === 'conhecido' ? c.knownSize : candidates.length
    const more = Math.max(0, total - shown.length - elsewhere)
    const cards = shown.length + (more > 0 ? 1 : 0)
    const cols = columnsFor(cards)
    return { c, shown, more, cols, box: gridBox(cards, cols) }
  })

  const columns: Sec[][] = []
  let colHeight = 0
  for (const s of secs) {
    const cur = columns[columns.length - 1]
    if (!cur || (colHeight + s.box.height > L.columnMaxHeight && cur.length > 0)) {
      columns.push([s])
      colHeight = s.box.height
    } else {
      cur.push(s)
      colHeight += L.sectionGap + s.box.height
    }
  }
  let colX = L.you.width / 2 + L.gapFromYou
  for (const column of columns) {
    const total = column.reduce((sum, s) => sum + s.box.height, 0) + (column.length - 1) * L.sectionGap
    let y = -total / 2
    for (const s of column) {
      const tone = toneOf.get(s.c.key)!
      const id = sectionNodeId(s.c.key)
      const groupsCaption = s.c.kind === 'empresa' ? 'empresa' : s.c.groups.length > 1 ? `${s.c.groups.length} grupos` : null
      nodes.push(section(id, { x: colX, y }, s.box, {
        kind: 'section', role: 'circle', label: s.c.name, count: options.lens === 'todos' ? s.c.size : s.c.knownSize,
        caption: s.c.size === 0 ? 'vazio · cadastre alguém aqui' : s.shown.length === 0 && s.more === 0 ? 'todos aparecem em outros círculos' : groupsCaption,
        tone, circleKey: s.c.key, circleKind: s.c.kind,
      }))
      s.shown.forEach((p, i) => nodes.push(personCard(p, id, gridPos(i, s.cols), tone)))
      if (s.more > 0) {
        nodes.push({
          id: `more:${s.c.key}`, type: 'more', parentId: id, extent: 'parent', position: gridPos(s.shown.length, s.cols),
          width: L.person.width, height: L.person.height, data: { kind: 'more', circleKey: s.c.key, count: s.more, tone },
        })
      }
      edges.push({ id: `b:${id}`, type: 'floating', source: YOU_ID, target: id, data: { kind: 'branch', color: tone } })
      top = Math.min(top, y)
      bottom = Math.max(bottom, y + s.box.height)
      y += s.box.height + L.sectionGap
    }
    colX += Math.max(...column.map((s) => s.box.width)) + L.columnGap
  }

  // ── Pontes: pessoa -> outros círculos visíveis em que ela também está ─────
  for (const id of placed) {
    const p = model.people[id]
    const home = nodes.find((n) => n.id === personNodeId(id))?.parentId
    let n = 0
    for (const key of p.circles) {
      if (!circleKeys.has(key) || sectionNodeId(key) === home) continue
      edges.push({ id: `x:${id}>${key}`, type: 'floating', source: personNodeId(id), target: sectionNodeId(key), data: { kind: 'bridge', color: toneOf.get(key)! } })
      if (++n >= L.maxBridgesPerPerson) break
    }
  }

  // ── Embaixo: comunidades (grupos grandes) ────────────────────────────────
  if (options.showCommunities && model.communities.length) {
    const C = L.community
    const list = model.communities
    const perRow = Math.min(C.perRow, list.length)
    const rows = Math.ceil(list.length / perRow)
    const box = { width: perRow * C.width + (perRow - 1) * L.cardGap + 2 * L.pad, height: L.head + rows * C.height + (rows - 1) * L.cardGap + L.pad }
    const id = sectionNodeId('~communities')
    const y = bottom + L.bottomGap
    nodes.push(section(id, { x: -box.width / 2, y }, box, {
      kind: 'section', role: 'communities', label: 'Comunidades', count: model.totals.communities,
      caption: model.totals.communities > list.length ? `as ${list.length} mais ativas` : 'grupos grandes',
      tone: NEUTRAL_TONE, circleKey: null, circleKind: null,
    }))
    list.forEach((c, i) => nodes.push({
      id: communityNodeId(c.key), type: 'community', parentId: id, extent: 'parent',
      position: { x: L.pad + (i % perRow) * (C.width + L.cardGap), y: L.head + Math.floor(i / perRow) * (C.height + L.cardGap) },
      width: C.width, height: C.height,
      data: { kind: 'community', key: c.key, name: c.name, size: c.size, knownSize: c.knownSize, msgs: c.msgTotal },
    }))
    edges.push({ id: `b:${id}`, type: 'floating', source: YOU_ID, target: id, data: { kind: 'community', color: NEUTRAL_TONE } })
  }

  return { nodes, edges, hiddenCircles: Math.max(0, circlesAll.length - circles.length) }
}

/** O que acende quando o foco está num nó: vizinhos por aresta e, pra seções, os cards de dentro. */
export function neighborhood(nodes: readonly Pick<MapNode, 'id' | 'parentId'>[], edges: readonly Pick<MapEdge, 'id' | 'source' | 'target'>[], focusId: string) {
  const lit = new Set([focusId])
  const litEdges = new Set<string>()
  for (const e of edges) {
    if (e.source === focusId || e.target === focusId) {
      lit.add(e.source)
      lit.add(e.target)
      litEdges.add(e.id)
    }
  }
  if (focusId.startsWith('s:')) {
    for (const n of nodes) if (n.parentId === focusId) lit.add(n.id)
  } else {
    const parent = nodes.find((n) => n.id === focusId)?.parentId
    if (parent) {
      lit.add(parent)
      for (const e of edges) if (e.target === parent && e.source === YOU_ID) litEdges.add(e.id)
    }
  }
  return { nodes: lit, edges: litEdges }
}

export type SearchHit = { selection: MapSelection; label: string; detail: string; tone: string }

export function searchMap(model: MapModel, query: string, limit = 8): SearchHit[] {
  const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const q = fold(query.trim())
  if (!q) return []
  const hits: (SearchHit & { rank: number })[] = []
  for (const c of [...model.circles, ...model.communities]) {
    const i = fold(c.name).indexOf(q)
    if (i >= 0) hits.push({ selection: { kind: 'circle', key: c.key }, label: c.name, detail: c.kind === 'comunidade' ? `comunidade · ${c.size}` : `círculo · ${c.knownSize} conhecidos`, tone: toneFor(c.key), rank: i === 0 ? 0 : 2 })
  }
  for (const p of Object.values(model.people)) {
    const i = fold(p.name).indexOf(q)
    if (i >= 0) hits.push({ selection: { kind: 'person', id: p.id }, label: p.name, detail: p.tier === 'proximo' ? 'próximo' : p.tier, tone: p.circles[0] ? toneFor(p.circles[0]) : NEUTRAL_TONE, rank: (i === 0 ? 0 : 2) + (p.tier === 'proximo' ? 0 : 1) })
  }
  return hits.sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label)).slice(0, limit)
}
