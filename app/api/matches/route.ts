import { getDb, refreshStats } from '@/db'
import { countPending, decide } from '@/lib/matches'

export const dynamic = 'force-dynamic'

type Decision = { a?: number; b?: number; decision?: string }
const valid = (d: Decision) => Number.isInteger(d.a) && Number.isInteger(d.b) && ['same', 'different', 'clear'].includes(d.decision ?? '')

/** { a, b, decision: 'same' | 'different' | 'clear' } ou { decisions: [...] } (escolha entre várias opções:
 *  recalcula uma vez só). Guarda as decisões e recalcula pessoas/mapa. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Decision & { decisions?: Decision[] }
  const list = body.decisions ?? [body]
  if (!list.length || !list.every(valid)) return Response.json({ error: 'esperado { a, b, decision } ou { decisions: [...] }' }, { status: 400 })
  const db = getDb()
  try {
    db.transaction(() => { for (const d of list) decide(db, d.a!, d.b!, d.decision as 'same' | 'different' | 'clear') })()
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 404 })
  }
  refreshStats(db)
  return Response.json({ pending: countPending(db) })
}
