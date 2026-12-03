import { getDb } from '@/db'
import { ProviderError } from '@/lib/meetings/providers'
import { connectKey, disconnectKey, isKeySource, keyStatus, syncKeySource } from '@/lib/meetings/sync'
import { reportUsage } from '@/lib/usage-report'
import { after } from 'next/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ source: string }> }

/** Fireflies e Fathom: { connected, email, syncedAt, error } */
export async function GET(_req: Request, { params }: Ctx) {
  const { source } = await params
  if (!isKeySource(source)) return Response.json({ error: 'fonte inválida' }, { status: 404 })
  return Response.json(keyStatus(getDb(), source))
}

/** { key }: confere a chave no serviço, guarda e começa a primeira sincronização. */
export async function POST(req: Request, { params }: Ctx) {
  const { source } = await params
  if (!isKeySource(source)) return Response.json({ error: 'fonte inválida' }, { status: 404 })
  const { key } = (await req.json().catch(() => ({}))) as { key?: unknown }
  if (typeof key !== 'string' || key.trim().length < 8) return Response.json({ error: 'cole a chave de API inteira' }, { status: 400 })
  const db = getDb()
  try {
    await connectKey(db, source, key)
  } catch (e) {
    return Response.json({ error: (e as Error).message, code: e instanceof ProviderError ? e.code : undefined }, { status: 400 })
  }
  after(async () => {
    await syncKeySource(db, source).catch(() => {}) // o erro fica registrado e aparece no card
    await reportUsage(db, { force: true })
  })
  return Response.json(keyStatus(db, source))
}

/** Desconecta (o que já foi importado continua). */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { source } = await params
  if (!isKeySource(source)) return Response.json({ error: 'fonte inválida' }, { status: 404 })
  disconnectKey(getDb(), source)
  return Response.json({ ok: true })
}
