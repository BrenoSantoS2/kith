import { getDb } from '@/db'
import { ProviderError } from '@/lib/meetings/providers'
import { isKeySource, syncKeySource } from '@/lib/meetings/sync'
import { reportUsage } from '@/lib/usage-report'
import { after } from 'next/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** Sincroniza agora (o botão do card). */
export async function POST(_req: Request, { params }: { params: Promise<{ source: string }> }) {
  const { source } = await params
  if (!isKeySource(source)) return Response.json({ error: 'fonte inválida' }, { status: 404 })
  const db = getDb()
  try {
    const r = await syncKeySource(db, source)
    if (r.status === 'failed') return Response.json({ error: (r.errors[0]?.msg ?? 'não deu pra importar').replace(/^FATAL:\s*/, '') }, { status: 400 })
    after(() => reportUsage(db, { force: true }))
    return Response.json({ ...r, errors: r.errors.slice(0, 100) })
  } catch (e) {
    return Response.json({ error: (e as Error).message, code: e instanceof ProviderError ? e.code : undefined }, { status: 400 })
  }
}
