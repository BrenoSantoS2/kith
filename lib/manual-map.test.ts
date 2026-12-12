import { describe, expect, it } from 'vitest'
import { buildMapGraph, DEFAULT_OPTIONS } from './map-graph'
import { buildProGraph } from './pro-graph'
import { circleKey, companyKey, companyMembers, manualMapModel, manualPeopleLayout, manualProModel, sectorKey, tierOf } from './manual-map'
import type { Person } from './manual-network'

let next = 1
function person(p: Partial<Person> & { name: string }): Person {
  return {
    id: next++, linkedinUrl: null, company: null, role: null, experience: null, networkSize: null, capitalAccess: null, closeness: null,
    sectors: [], circles: [], relationshipTypes: [], notes: null, nextContactAt: null, lastContactAt: null, ...p,
  }
}

describe('proximidade', () => {
  it('só vira próximo quando a ficha diz; vazio e desconhecido ficam distantes', () => {
    expect(tierOf('Próximo')).toBe('proximo')
    expect(tierOf('proxima')).toBe('proximo')
    expect(tierOf('Conhecido')).toBe('conhecido')
    expect(tierOf('Distante')).toBe('periferia')
    expect(tierOf(null)).toBe('periferia')
    expect(tierOf('')).toBe('periferia')
    expect(tierOf('não sei')).toBe('periferia')
  })
})

describe('modelo social', () => {
  const ana = person({ name: 'Ana', closeness: 'Próximo', circles: ['Trabalho', 'Faculdade'], company: 'Acme' })
  const bia = person({ name: 'Bia', closeness: 'Conhecido', circles: ['Trabalho'] })
  const lia = person({ name: 'Lia' })
  const model = manualMapModel([lia, bia, ana])

  it('círculos vêm da ficha, com todos os membros', () => {
    const trabalho = model.circles.find((c) => c.key === circleKey('Trabalho'))!
    expect(trabalho).toMatchObject({ name: 'Trabalho', kind: 'grupos', size: 2, knownSize: 2 })
    expect(trabalho.members.map((m) => m.id)).toEqual([ana.id, bia.id])
    expect(model.people[ana.id].circles).toEqual([circleKey('Trabalho'), circleKey('Faculdade')])
  })

  it('quem não tem círculo aparece em "sem círculo", em qualquer proximidade', () => {
    expect(model.direct).toEqual([lia.id])
    expect(model.totals).toMatchObject({ proximo: 1, conhecido: 1, periferia: 1, circles: 2, communities: 0 })
  })

  it('não inventa mensagens, comunidades nem fotos', () => {
    expect(model.communities).toEqual([])
    for (const p of Object.values(model.people)) expect(p).toMatchObject({ msgTotal: 0, msgOut: 0, photoId: null })
  })

  it('todo mundo vira um card; as únicas linhas saem de você ou ligam a pessoa a outro círculo dela', () => {
    const g = buildMapGraph(model, DEFAULT_OPTIONS)
    const cards = g.nodes.filter((n) => n.type === 'person').map((n) => (n.data as { id: number }).id).sort()
    expect(cards).toEqual([ana.id, bia.id, lia.id].sort())
    const personIds = new Set(g.nodes.filter((n) => n.type === 'person').map((n) => n.id))
    // nenhuma aresta pessoa -> pessoa
    for (const e of g.edges) expect(personIds.has(e.source) && personIds.has(e.target)).toBe(false)
    const bridges = g.edges.filter((e) => e.data?.kind === 'bridge')
    expect(bridges).toHaveLength(1) // Ana também está em Faculdade
  })

  it('esfriando: próximos sem contato registrado há 45+ dias', () => {
    const now = Date.parse('2026-12-07T12:00:00Z')
    const old = person({ name: 'Caio', closeness: 'Próximo', lastContactAt: '2026-09-01' })
    const fresh = person({ name: 'Duda', closeness: 'Próximo', lastContactAt: '2026-12-01' })
    const far = person({ name: 'Eva', closeness: 'Conhecido', lastContactAt: '2025-01-01' })
    const never = person({ name: 'Fred', closeness: 'Próximo' })
    expect(manualMapModel([old, fresh, far, never], now).cooling).toEqual([old.id])
  })
})

describe('modelo profissional', () => {
  const a = person({ name: 'Ana', company: 'Acme', sectors: ['Tecnologia & startups'], closeness: 'Próximo', experience: 'Fundador' })
  const b = person({ name: 'Bruno', company: 'acme', sectors: ['Tecnologia & startups', 'Saúde'] })
  const c = person({ name: 'Carla', company: 'Padaria', sectors: [] })
  const d = person({ name: 'Davi', sectors: ['Agro'] })
  const pro = manualProModel([a, b, c, d])

  it('agrupa empresa pelo nome e põe no setor mais comum dela', () => {
    const tech = pro.sectors.find((s) => s.key === 'tech')!
    expect(tech.label).toBe('Tecnologia & startups')
    expect(tech.companies).toEqual([expect.objectContaining({ key: companyKey('Acme'), people: 2, close: 1, decisionMakers: 1 })])
  })

  it('empresa sem setor vai para "Sem setor"; setor livre ganha chave própria', () => {
    expect(pro.sectors.at(-1)).toMatchObject({ key: 'outros', label: 'Sem setor' })
    expect(pro.sectors.at(-1)!.companies.map((x) => x.name)).toEqual(['Padaria'])
    expect(sectorKey('Agro')).toBe('m:agro')
    expect(pro.totals.companies).toBe(2)
  })

  it('setor novo aparece mesmo sem empresa, e a empresa entra em todo setor que alguém dela marcou', () => {
    const agro = pro.sectors.find((s) => s.key === 'm:agro')!
    expect(agro).toMatchObject({ label: 'Agro', totalCompanies: 0 })
    expect(agro.companies).toEqual([expect.objectContaining({ key: '~solo:m:agro', name: 'Sem empresa', people: 1 })])
    expect(companyMembers([a, b, c, d], '~solo:m:agro').map((p) => p.id)).toEqual([d.id])
    const saude = pro.sectors.find((s) => s.key === 'saude')!
    expect(saude.companies.map((x) => x.key)).toEqual([companyKey('Acme')])
    expect(saude.companies[0].sector).toBe('tech') // principal continua sendo o mais marcado
  })

  it('no grafo, cada setor vira uma seção e nenhum nó repete id', () => {
    const g = buildProGraph(pro, manualMapModel([a, b, c, d]), DEFAULT_OPTIONS)
    const ids = g.nodes.map((n) => n.id)
    expect(new Set(ids).size).toBe(ids.length)
    const sections = g.nodes.filter((n) => n.type === 'section').map((n) => (n.data as { sectorKey?: string }).sectorKey)
    expect(sections).toEqual(expect.arrayContaining(['tech', 'saude', 'm:agro', 'outros']))
  })

  it('decisores pela experiência da ficha', () => {
    expect(pro.decisionMakers.map((p) => p.id)).toEqual([a.id])
  })
})

describe('modo expandida', () => {
  it('cada pessoa aparece uma vez, com grupos mesmo pequenos', () => {
    const people = [
      person({ name: 'Ana', closeness: 'Próximo', circles: ['Família'] }),
      person({ name: 'Bia', company: 'Acme' }),
      person({ name: 'Lia' }),
    ]
    const l = manualPeopleLayout(people, 'todos')
    expect([...l.ids].sort()).toEqual(people.map((p) => p.id).sort())
    expect(l.clusters.map((c) => c.name).sort()).toEqual(['Acme', 'Distantes ou sem proximidade', 'Família'].sort())
    expect(manualPeopleLayout(people, 'proximo').ids).toEqual([people[0].id])
  })

  it('quem está em mais de um grupo ou setor fica num só lugar e ganha pontes para os outros', () => {
    const ana = person({ name: 'Ana', closeness: 'Próximo', circles: ['Família', 'Corrida'], sectors: ['Saúde', 'Tecnologia & startups'], company: 'Acme' })
    const bia = person({ name: 'Bia', closeness: 'Conhecido', circles: ['Corrida'] })
    const l = manualPeopleLayout([ana, bia], 'todos')
    expect([...l.ids].sort()).toEqual([ana.id, bia.id].sort()) // continua uma bolinha por pessoa
    const name = (ci: number) => l.clusters[ci].name
    const at = (id: number) => l.ids.indexOf(id)
    expect(name(l.cluster[at(ana.id)])).toBe('Família') // principal: o primeiro grupo da ficha
    expect(l.links[at(ana.id)].map(name).sort()).toEqual(['Corrida', 'Saúde', 'Tecnologia & startups'])
    expect(l.links[at(bia.id)]).toBeUndefined() // só um grupo: sem ponte
    // setor que ninguém tem como principal aparece mesmo assim, contando só quem chega por ponte
    const saude = l.clusters.find((c) => c.name === 'Saúde')!
    expect(saude).toMatchObject({ kind: 'sector', count: 0, linked: 1 })
    expect(l.clusters.find((c) => c.name === 'Corrida')).toMatchObject({ count: 1, linked: 1 })
    for (const c of l.clusters) expect(Number.isFinite(c.x) && Number.isFinite(c.y)).toBe(true)
  })

  it('grupo criado no mapa e ainda vazio também aparece na Expandida', () => {
    const l = manualPeopleLayout([person({ name: 'Ana', circles: ['Família'] })], 'todos', { circles: ['Corrida de domingo'], sectors: ['Agronegócio'] })
    expect(l.clusters.map((c) => [c.name, c.count]).sort()).toEqual([['Agronegócio', 0], ['Corrida de domingo', 0], ['Família', 1]])
  })
})
