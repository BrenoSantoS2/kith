import { getDb } from '@/db'
import { disconnect, outlookStatus } from '@/lib/outlook/client'

export const dynamic = 'force-dynamic'

/** { connected, email, syncedAt, error } */
export function GET() {
  return Response.json(outlookStatus(getDb()))
}

/** Desconecta (o que já foi importado continua). Pra revogar de vez: account.microsoft.com › Privacidade › Apps. */
export function DELETE() {
  disconnect(getDb())
  return Response.json({ ok: true })
}
