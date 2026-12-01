import { getDb } from '@/db'
import { listContacts, parseParams } from '@/lib/queries'

export const dynamic = 'force-dynamic'

export function GET(req: Request) {
  const t0 = performance.now()
  const res = listContacts(getDb(), parseParams(new URL(req.url).searchParams))
  return Response.json({ ...res, ms: Math.round(performance.now() - t0) })
}
