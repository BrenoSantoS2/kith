import { getDb, refreshStats } from '@/db'

export const dynamic = 'force-dynamic'

/** Renomear ({ name }) ou esconder ({ hidden }). Fica em circle_label e sobrevive a remapeamentos. */
export async function POST(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key: raw } = await params
  const key = decodeURIComponent(raw)
  const db = getDb()
  if (!db.prepare(`SELECT 1 FROM circle WHERE key = ?`).get(key)) return Response.json({ error: 'círculo não existe' }, { status: 404 })
  const body = (await req.json().catch(() => ({}))) as { name?: string | null; hidden?: boolean }
  const name = body.name === null ? null : typeof body.name === 'string' ? body.name.trim().slice(0, 120) || null : undefined
  db.prepare(`INSERT INTO circle_label(key) VALUES (?) ON CONFLICT(key) DO NOTHING`).run(key)
  if (name !== undefined) db.prepare(`UPDATE circle_label SET name = ? WHERE key = ?`).run(name, key)
  if (typeof body.hidden === 'boolean') db.prepare(`UPDATE circle_label SET hidden = ? WHERE key = ?`).run(body.hidden ? 1 : 0, key)
  refreshStats(db)
  return Response.json(db.prepare(`SELECT c.key, c.name, c.auto_name autoName, COALESCE(l.hidden, 0) hidden FROM circle c LEFT JOIN circle_label l ON l.key = c.key WHERE c.key = ?`).get(key))
}
