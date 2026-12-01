import { getDb } from '@/db'
import { loadPerson } from '@/lib/person'

export const dynamic = 'force-dynamic'

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = loadPerson(getDb(), Number(id))
  return p ? Response.json(p) : Response.json({ error: 'não encontrado' }, { status: 404 })
}
