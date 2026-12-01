import { stopRun } from '@/lib/chat/runs'

export const dynamic = 'force-dynamic'

/** Para o turno em andamento (botão de parar). */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  stopRun(Number((await params).id))
  return Response.json({ ok: true })
}
