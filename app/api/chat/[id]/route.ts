import { getDb } from '@/db'

export const dynamic = 'force-dynamic'

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  getDb().prepare(`DELETE FROM chat WHERE id = ?`).run(Number(id))
  return Response.json({ ok: true })
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { title } = (await req.json().catch(() => ({}))) as { title?: string }
  const t = (title ?? '').trim().slice(0, 120)
  if (!t) return Response.json({ error: 'título vazio' }, { status: 400 })
  getDb().prepare(`UPDATE chat SET title = ? WHERE id = ?`).run(t, Number(id))
  return Response.json({ ok: true })
}
