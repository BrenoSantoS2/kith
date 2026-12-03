import { getDb } from '@/db'
import { startConnect } from '@/lib/outlook/client'

export const dynamic = 'force-dynamic'

/** Link de login da Microsoft. O retorno vem pra este servidor como http://localhost:<porta> (o que foi registrado). */
export function POST(req: Request) {
  const host = req.headers.get('host') ?? ''
  const m = /^(127\.0\.0\.1|localhost)(?::(\d+))?$/.exec(host)
  if (!m) return Response.json({ error: 'abra o Kith pelo app pra conectar o Outlook' }, { status: 400 })
  try {
    return Response.json({ url: startConnect(getDb(), m[2] ?? '') })
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 })
  }
}
