import { getDb } from '@/db'
import { disconnect, granolaStatus } from '@/lib/granola/mcp'

export const dynamic = 'force-dynamic'

/** { connected, email, syncedAt, error } */
export function GET() {
  return Response.json(granolaStatus(getDb()))
}

/** Desconecta (o que já foi importado continua). */
export async function DELETE() {
  await disconnect(getDb())
  return Response.json({ ok: true })
}
