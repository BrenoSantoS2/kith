import { getDb } from '@/db'
import { runImport, SOURCES, type Source } from '@/importers'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  const { source, path, me, dateFormat } = await req.json()
  if (!SOURCES.includes(source)) return Response.json({ error: 'fonte inválida' }, { status: 400 })
  const r = runImport(getDb(), source as Source, path ?? '', { me: me || undefined, dateFormat: dateFormat || undefined })
  return Response.json({ ...r, errors: r.errors.slice(0, 100) })
}
