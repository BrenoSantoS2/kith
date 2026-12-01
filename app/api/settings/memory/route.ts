import { getDb } from '@/db'
import { addMemory, listMemory, removeMemory } from '@/lib/chat/memory'

export const dynamic = 'force-dynamic'

export async function GET() {
  return Response.json({ items: listMemory(getDb()) })
}

/** { text } grava um fato. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { text?: string }
  if (!body.text?.trim()) return Response.json({ error: 'escreva o fato' }, { status: 400 })
  const db = getDb()
  addMemory(db, body.text)
  return Response.json({ items: listMemory(db) })
}

/** ?id=N apaga um fato. */
export async function DELETE(req: Request) {
  const id = Number(new URL(req.url).searchParams.get('id'))
  if (!Number.isInteger(id)) return Response.json({ error: 'id inválido' }, { status: 400 })
  const db = getDb()
  removeMemory(db, id)
  return Response.json({ items: listMemory(db) })
}
