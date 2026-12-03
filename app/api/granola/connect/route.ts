import { getDb } from '@/db'
import { startConnect } from '@/lib/granola/mcp'

export const dynamic = 'force-dynamic'

/** Devolve o link de login do Granola, que a tela abre no navegador. O retorno vem pra este mesmo servidor. */
export async function POST(req: Request) {
  // o servidor do Kith só escuta no próprio computador: o retorno do login tem que ser esse mesmo endereço
  const host = req.headers.get('host') ?? ''
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return Response.json({ error: 'abra o Kith pelo app pra conectar o Granola' }, { status: 400 })
  try {
    return Response.json({ url: await startConnect(getDb(), `http://${host}`) })
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 })
  }
}
