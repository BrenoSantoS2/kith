import { DECISION_LEVELS } from './taxonomy'
import { LAYOUT as L, YOU_ID, toneFor, companyNodeId, personNodeId, sectorNodeId, type CompanyNode, type MapEdge, type MapGraph, type MapNode, type MapOptions, type PersonNode, type SectionNode } from './map-graph'
import type { MapModel } from './map-model'
import type { ProCompany, ProModel, ProPerson } from './pro-model'

const isSolo = (key: string) => key.startsWith('~solo:')

// Mapa profissional: você no centro e as seções (setores com empresas, decisores) encaixadas ao redor,
// as mais fortes mais perto. Decisores preferem a esquerda, setores começam pela direita.
// O decisor liga (tracejado) à empresa dele, quando ela está no mapa.

type Box = { x: number; y: number; w: number; h: number }
const overlaps = (a: Box, b: Box, gap: number) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap

/**
 * Encaixe radial guloso: cada caixa (na ordem dada) vai pro ponto livre mais perto do centro,
 * numa elipse achatada (a tela é larga). Empate de raio: o ângulo mais perto do preferido.
 */
export function packAround(center: Box, items: { w: number; h: number; prefer: number }[], gap = 44): { x: number; y: number }[] {
  const placed: Box[] = [center]
  const out: { x: number; y: number }[] = []
  const ANGLES = 72
  for (const it of items) {
    let best: { x: number; y: number } | null = null
    for (let r = 0; r < 12000 && !best; r += 16) {
      let bestDiff = Infinity
      for (let k = 0; k < ANGLES; k++) {
        const a = (k / ANGLES) * Math.PI * 2
        const box = { x: Math.cos(a) * r * 1.7 - it.w / 2, y: Math.sin(a) * r - it.h / 2, w: it.w, h: it.h }
        if (placed.some((p) => overlaps(box, p, gap))) continue
        const diff = Math.abs(Math.atan2(Math.sin(a - it.prefer), Math.cos(a - it.prefer)))
        if (diff < bestDiff) { bestDiff = diff; best = { x: box.x, y: box.y } }
      }
    }
    best ??= { x: 0, y: 0 }
    placed.push({ ...best, w: it.w, h: it.h })
    out.push(best)
  }
  return out
}

export const SECTOR_TONES: Record<string, string> = {
  financas: '#5F7F99', tech: '#6E9277', consultoria: '#8C7BA8', juridico: '#A5805F', educacao: '#5E8C8C',
  industria: '#8F8F6A', marketing: '#A87A86', imobiliario: '#9A8A6E', energia: '#7C8590', saude: '#6F9A92', publico: '#8A8F9C', outros: '#9AA0A6',
}

const CO = { width: 248, height: 96, perSector: 9 }
/** cabeçalho do card de setor (título grande + ícone); igual ao .map-sector-head */
const SEC_HEAD = 76

function companyVisible(c: ProCompany, lens: MapOptions['lens']) {
  return lens === 'todos' ? true : lens === 'conhecido' ? c.known > 0 : c.close > 0
}

export function buildProGraph(pro: ProModel, social: MapModel, options: MapOptions): MapGraph {
  const nodes: MapNode[] = []
  const edges: MapEdge[] = []
  nodes.push({
    id: YOU_ID, type: 'you', position: { x: -L.you.width / 2, y: -L.you.height / 2 }, width: L.you.width, height: L.you.height, zIndex: 1000,
    data: { kind: 'you', name: social.self.name, proximo: social.totals.proximo, conhecido: social.totals.conhecido, circles: pro.totals.companies },
  })

  // ── direita: setores com empresas ────────────────────────────────────────
  const sectors = pro.sectors.filter((s) => options.showCompanies || s.key !== 'outros')
  const companyIds = new Set<string>()
  type Sec = { key: string; label: string; tone: string; list: ProCompany[]; more: number; cols: number; w: number; h: number; known: number; caption: string }
  const secs: Sec[] = []
  for (const s of sectors) {
    const visible = s.companies.filter((c) => companyVisible(c, options.lens))
    // setor criado no mapa e ainda vazio: aparece em qualquer lente, senão sumiria logo depois de criado
    const empty = s.companies.length === 0
    if (!visible.length && !empty) continue
    const list = visible.slice(0, CO.perSector)
    const more = Math.max(0, visible.length - list.length)
    const cards = list.length + (more > 0 ? 1 : 0)
    const cols = cards <= 3 ? Math.max(cards, 1) : cards <= 6 ? 2 : 3
    const rows = Math.ceil(cards / cols)
    const real = visible.filter((c) => !isSolo(c.key)).length
    const solo = visible.find((c) => isSolo(c.key))
    const caption = empty ? 'vazio · cadastre alguém aqui'
      : [real ? `${real} ${real === 1 ? 'empresa' : 'empresas'}` : null, solo ? `${solo.people} sem empresa` : null].filter(Boolean).join(' · ')
    secs.push({
      key: s.key, label: s.label, tone: SECTOR_TONES[s.key] ?? toneFor(s.key), list, more, cols, known: s.known, caption,
      w: cols * CO.width + (cols - 1) * L.cardGap + 2 * L.pad, h: SEC_HEAD + (rows ? rows * CO.height + (rows - 1) * L.cardGap : 0) + L.pad,
    })
  }
  // decisores (tamanho primeiro; os nós vêm depois, quando as empresas já estão no mapa)
  const dms = options.showDirect ? pro.decisionMakers.filter((p) => options.lens !== 'proximo' || p.tier === 'proximo') : []
  const dmCols = dms.length > 8 ? 2 : 1
  const dmRows = Math.ceil(dms.length / dmCols)
  const dmBox = { w: dmCols * L.person.width + (dmCols - 1) * L.cardGap + 2 * L.pad, h: L.head + dmRows * L.person.height + (dmRows - 1) * L.cardGap + L.pad }

  // encaixe ao redor de você: decisores primeiro (à esquerda), depois setores do mais forte pro mais fraco, começando pela direita
  const ordered = [...secs].sort((a, b) => b.known - a.known)
  const items = [
    ...(dms.length ? [{ ...dmBox, prefer: Math.PI }] : []),
    ...ordered.map((sec, i) => ({ w: sec.w, h: sec.h, prefer: i % 2 ? -Math.PI / 4 : Math.PI / 4 })),
  ]
  const you = { x: -L.you.width / 2, y: -L.you.height / 2, w: L.you.width, h: L.you.height }
  const spots = packAround(you, items)
  const dmSpot = dms.length ? spots.shift()! : null

  ordered.forEach((s, si) => {
    const spot = spots[si]
    const id = sectorNodeId(s.key)
    nodes.push({
      id, type: 'section', position: { x: spot.x, y: spot.y }, width: s.w, height: s.h, selectable: false,
      data: { kind: 'section', role: 'sector', label: s.label, count: s.known, caption: s.caption, tone: s.tone, circleKey: null, circleKind: null, sectorKey: s.key },
    } as SectionNode)
    s.list.forEach((c, i) => {
      // a mesma empresa pode estar em vários setores; o nó principal (o do link e da busca) fica no setor dela
      const primary = c.sector === s.key
      const nid = primary ? companyNodeId(c.key) : `${companyNodeId(c.key)}@${s.key}`
      if (primary) companyIds.add(c.key)
      nodes.push({
        id: nid, type: 'company', parentId: id, extent: 'parent', width: CO.width, height: CO.height,
        position: { x: L.pad + (i % s.cols) * (CO.width + L.cardGap), y: SEC_HEAD + Math.floor(i / s.cols) * (CO.height + L.cardGap) },
        data: { kind: 'company', key: c.key, name: c.name, subsector: c.subsector, people: c.people, close: c.close, decisionMakers: c.decisionMakers, bestTier: c.bestTier, tone: s.tone, top: c.top, logoFile: c.logoFile, domain: c.domain },
      } as CompanyNode)
    })
    if (s.more > 0) {
      const i = s.list.length
      nodes.push({
        id: `morec:${s.key}`, type: 'moreCompanies', parentId: id, extent: 'parent', width: CO.width, height: CO.height,
        position: { x: L.pad + (i % s.cols) * (CO.width + L.cardGap), y: SEC_HEAD + Math.floor(i / s.cols) * (CO.height + L.cardGap) },
        data: { kind: 'moreCompanies', sector: s.key, count: s.more, tone: s.tone },
      })
    }
    edges.push({ id: `b:${id}`, type: 'floating', source: YOU_ID, target: id, data: { kind: 'branch', color: s.tone } })
  })

  // ── esquerda: decisores que você conhece ─────────────────────────────────
  if (dmSpot) {
    const cols = dmCols
    const { w, h } = dmBox
    const id = sectorNodeId('~decision')
    nodes.push({
      id, type: 'section', position: dmSpot, width: w, height: h, selectable: false,
      data: { kind: 'section', role: 'decision', label: 'Decisores que você conhece', count: dms.length, caption: `diretoria pra cima · ${pro.totals.decisionMakers} no total`, tone: '#5B6168', circleKey: null, circleKind: null },
    } as SectionNode)
    dms.forEach((p: ProPerson, i) => {
      nodes.push({
        id: personNodeId(p.id), type: 'person', parentId: id, extent: 'parent', width: L.person.width, height: L.person.height,
        position: { x: L.pad + (i % cols) * (L.person.width + L.cardGap), y: L.head + Math.floor(i / cols) * (L.person.height + L.cardGap) },
        data: {
          kind: 'person', id: p.id, name: p.name, tier: p.tier as PersonNode['data']['tier'], msgTotal: 0, msgOut: 0, last: null, circles: 0,
          tone: '#5B6168', photoId: p.photoId, coolingDays: null, company: [p.position && shortTitle(p.position), p.company].filter(Boolean).join(' · ') || null, linkedin: false,
        },
      } as PersonNode)
      if (p.companyKey && companyIds.has(p.companyKey)) {
        edges.push({ id: `x:${p.id}>${p.companyKey}`, type: 'floating', source: personNodeId(p.id), target: companyNodeId(p.companyKey), data: { kind: 'bridge', color: '#5B6168' } })
      }
    })
    edges.push({ id: `b:${id}`, type: 'floating', source: YOU_ID, target: id, data: { kind: 'branch', color: '#5B6168' } })
  }

  return { nodes, edges, hiddenCircles: Math.max(0, pro.sectors.length - sectors.length) }
}

function shortTitle(t: string) {
  const s = t.split(/[|@,;]/)[0].trim()
  return s.length > 28 ? `${s.slice(0, 27)}…` : s
}

export function isDecisionMaker(seniority: string | null) {
  return !!seniority && (DECISION_LEVELS as readonly string[]).includes(seniority)
}
