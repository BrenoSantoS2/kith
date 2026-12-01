import { describe, expect, it } from 'vitest'
import { groupMatches } from './match-groups'
import type { MatchRow, MatchSide } from './matches'

const s = (id: number) => ({ id }) as MatchSide
const row = (a: number, b: number, score = 0.8) => ({ a: s(a), b: s(b), score, reason: 'nome', method: null }) as MatchRow

describe('agrupar candidatos', () => {
  it('um contato com 2 opções vira uma escolha; o resto fica em par', () => {
    const g = groupMatches([row(1, 2, 0.9), row(3, 4, 0.85), row(1, 5, 0.8)])
    expect(g).toHaveLength(2)
    expect(g[0]).toMatchObject({ kind: 'branch', hub: { id: 1 } })
    expect(g[0].kind === 'branch' && g[0].options.map((o) => o.side.id)).toEqual([2, 5])
    expect(g[1]).toMatchObject({ kind: 'pair', row: { a: { id: 3 } } })
  })
  it('o contato pode estar do lado b', () => {
    const g = groupMatches([row(2, 9), row(3, 9)])
    expect(g).toMatchObject([{ kind: 'branch', hub: { id: 9 } }])
  })
})
