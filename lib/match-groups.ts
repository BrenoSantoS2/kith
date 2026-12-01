// Sem dependência de servidor: usado no navegador (tela Revisar).
import type { MatchRow, MatchSide } from './matches'

export type MatchOption = { side: MatchSide; score: number; reason: string; row: MatchRow }
export type MatchGroup = { kind: 'pair'; row: MatchRow } | { kind: 'branch'; hub: MatchSide; options: MatchOption[] }

/** Um contato com 2+ candidatos vira uma escolha só (o contato e os ramos pra cada opção). */
export function groupMatches(rows: MatchRow[]): MatchGroup[] {
  const count = new Map<number, number>()
  for (const r of rows) for (const id of [r.a.id, r.b.id]) count.set(id, (count.get(id) ?? 0) + 1)
  const used = new Set<MatchRow>()
  const out: MatchGroup[] = []
  for (const r of rows) {
    if (used.has(r)) continue
    const ca = count.get(r.a.id) ?? 0
    const cb = count.get(r.b.id) ?? 0
    const hubId = Math.max(ca, cb) >= 2 ? (ca >= cb ? r.a.id : r.b.id) : null
    if (hubId == null) { used.add(r); out.push({ kind: 'pair', row: r }); continue }
    const mine = rows.filter((x) => !used.has(x) && (x.a.id === hubId || x.b.id === hubId))
    if (mine.length < 2) { used.add(r); out.push({ kind: 'pair', row: r }); continue }
    for (const x of mine) used.add(x)
    const hub = r.a.id === hubId ? r.a : r.b
    out.push({ kind: 'branch', hub, options: mine.map((x) => ({ side: x.a.id === hubId ? x.b : x.a, score: x.score, reason: x.reason, row: x })) })
  }
  return out
}
