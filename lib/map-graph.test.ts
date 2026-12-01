import { describe, expect, it } from 'vitest'
import { buildMapGraph, DEFAULT_OPTIONS, neighborhood, searchMap, type MapNode } from './map-graph'
import type { MapCircle, MapModel, MapPerson } from './map-model'

function person(id: number, tier: MapPerson['tier'], circles: string[] = []): MapPerson {
  return { id, name: `Pessoa ${id}`, tier, score: 100 - id, msgTotal: 1, msgOut: tier === 'proximo' ? 1 : 0, last: null, source: 'whatsapp', sources: ['whatsapp'], company: null, photoId: null, circles }
}
function circle(key: string, members: number[], extra: Partial<MapCircle> = {}): MapCircle {
  return {
    key, kind: 'grupos', name: key, autoName: key, size: members.length, knownSize: members.length, msgTotal: 0, msgOut: 0, last: null, score: 0,
    groups: [], members: members.map((id) => ({ id, weight: 1, msgs: 0 })), ...extra,
  }
}
function model(people: MapPerson[], circles: MapCircle[], extra: Partial<MapModel> = {}): MapModel {
  return {
    self: { name: 'Eu' }, totals: { proximo: 0, conhecido: 0, periferia: 0, circles: circles.length, communities: 0 },
    circles, communities: [], people: Object.fromEntries(people.map((p) => [p.id, p])), direct: [], cooling: [], coolingDays: 45, ...extra,
  }
}

/** Caixa absoluta de cada nó (filhos somam a posição do pai). */
function boxes(nodes: MapNode[]) {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  return nodes.map((n) => {
    const parent = n.parentId ? byId.get(n.parentId)! : null
    const x = n.position.x + (parent?.position.x ?? 0)
    const y = n.position.y + (parent?.position.y ?? 0)
    return { id: n.id, parentId: n.parentId, x, y, w: n.width!, h: n.height! }
  })
}
const overlap = (a: ReturnType<typeof boxes>[0], b: ReturnType<typeof boxes>[0]) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

describe('buildMapGraph', () => {
  const big = () => {
    const people: MapPerson[] = []
    const circles: MapCircle[] = []
    for (let c = 0; c < 20; c++) {
      const ids = Array.from({ length: 3 + (c % 15) }, (_, i) => c * 100 + i)
      ids.forEach((id) => people.push(person(id, id % 3 === 0 ? 'proximo' : 'conhecido', [`k${c}`])))
      circles.push(circle(`k${c}`, ids))
    }
    // gente em dois círculos
    people.find((p) => p.id === 100)!.circles.push('k0')
    circles[0].members.push({ id: 100, weight: 1, msgs: 0 })
    const direct = Array.from({ length: 30 }, (_, i) => 9000 + i)
    direct.forEach((id) => people.push(person(id, 'proximo')))
    const cooling = [9100, 9101]
    cooling.forEach((id) => people.push(person(id, 'proximo', ['k1'])))
    const communities = Array.from({ length: 7 }, (_, i) => circle(`c:${i}`, [], { kind: 'comunidade', size: 300 }))
    return model(people, circles, { direct, cooling, communities })
  }

  it('nenhum par de nós irmãos se sobrepõe', () => {
    const g = buildMapGraph(big(), { ...DEFAULT_OPTIONS })
    const b = boxes(g.nodes)
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) {
      const [x, y] = [b[i], b[j]]
      if (x.parentId !== y.parentId) continue // filho dentro do pai é esperado
      expect(overlap(x, y), `${x.id} x ${y.id}`).toBe(false)
    }
  })

  it('cada pessoa aparece uma vez só; quem está em dois círculos ganha ponte', () => {
    const g = buildMapGraph(big(), { ...DEFAULT_OPTIONS })
    const ids = g.nodes.filter((n) => n.type === 'person').map((n) => n.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(g.edges.some((e) => e.data?.kind === 'bridge' && e.source === 'p:100' && e.target === 's:k0')).toBe(true)
  })

  it('pontes só apontam pra seções que existem', () => {
    const g = buildMapGraph(big(), { ...DEFAULT_OPTIONS })
    const ids = new Set(g.nodes.map((n) => n.id))
    for (const e of g.edges) {
      expect(ids.has(e.source)).toBe(true)
      expect(ids.has(e.target)).toBe(true)
    }
    expect(g.hiddenCircles).toBe(0) // todos os círculos entram
  })

  it('lente "próximos" esconde conhecidos', () => {
    const g = buildMapGraph(big(), { ...DEFAULT_OPTIONS, lens: 'proximo' })
    for (const n of g.nodes) if (n.data.kind === 'person') expect(n.data.tier).toBe('proximo')
  })

  it('camadas desligadas somem', () => {
    const g = buildMapGraph(big(), { ...DEFAULT_OPTIONS, showDirect: false, showCooling: false, showCommunities: false })
    expect(g.nodes.some((n) => n.id === 's:~direct' || n.id === 's:~cooling' || n.id === 's:~communities')).toBe(false)
  })

  it('modelo vazio desenha só você', () => {
    const g = buildMapGraph(model([], []))
    expect(g.nodes.map((n) => n.id)).toEqual(['you'])
    expect(g.edges).toEqual([])
  })

  it('hover numa seção acende os cards dela', () => {
    const g = buildMapGraph(big(), { ...DEFAULT_OPTIONS })
    const hood = neighborhood(g.nodes, g.edges, 's:k2')
    const kids = g.nodes.filter((n) => n.parentId === 's:k2').map((n) => n.id)
    for (const k of kids) expect(hood.nodes.has(k)).toBe(true)
  })

  it('busca acha pessoa e círculo sem acento', () => {
    const m = big()
    m.people[0].name = 'João Conceição'
    expect(searchMap(m, 'conceicao')[0]).toMatchObject({ selection: { kind: 'person', id: 0 } })
    expect(searchMap(m, 'k1')[0].selection).toEqual({ kind: 'circle', key: 'k1' })
  })
})
