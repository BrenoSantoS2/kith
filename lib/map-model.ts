import type { Tier } from './taxonomy'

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

export const COOLING_DAYS = 45
