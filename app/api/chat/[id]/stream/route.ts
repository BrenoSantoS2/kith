import { getDb } from '@/db'
import { isInterrupted } from '@/lib/chat/agent'
import { getRun, NDJSON, startRun, streamRun } from '@/lib/chat/runs'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** Reconecta no turno em andamento (204 se não tem nenhum). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const run = getRun(Number((await params).id))
  if (!run || run.done) return new Response(null, { status: 204 })
  return new Response(streamRun(run, req.signal), { headers: NDJSON })
}

/** Continua um turno que parou no meio (ex.: servidor reiniciou). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id)
  const db = getDb()
  if (!isInterrupted(db, id)) return Response.json({ error: 'nada pra continuar' }, { status: 409 })
  let run
  try { run = startRun(db, id, null) } catch (e) { return Response.json({ error: (e as Error).message }, { status: 409 }) }
  return new Response(streamRun(run, req.signal), { headers: NDJSON })
}
