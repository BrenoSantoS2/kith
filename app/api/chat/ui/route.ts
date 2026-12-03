import { getDb } from '@/db'
import { relationshipDynamics } from '@/lib/chat/dynamics'
import { pathTo } from '@/lib/chat/tools'
import { loadPerson } from '@/lib/person'

export const dynamic = 'force-dynamic'

// Dados dos cartões que a IA põe no meio da resposta (bloco ```kith no texto, app/chat/gen-ui.tsx). A IA só escolhe
// o tipo e a pessoa; os números vêm daqui, do banco local, pra nenhum gráfico depender de número escrito pela IA.

type DB = ReturnType<typeof getDb>
const primaryOf = (db: DB, id: number) =>
  (db.prepare(`SELECT COALESCE(person_id, contact_id) FROM contact_stats WHERE contact_id = ?`).pluck().get(id) as number | undefined) ?? id

/** O básico de alguém pro cabeçalho dos cartões. */
function head(db: DB, id: number) {
  const p = loadPerson(db, id)
  if (!p) return null
  return { id, name: p.name ?? '—', tier: p.tier, company: p.company, position: p.position, messages: p.msgTotal, last: p.last, groups: p.groupCount, photo: p.photoId != null }
}

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams
  const kind = q.get('kind')
  const raw = Number(q.get('id'))
  if (!Number.isInteger(raw) || raw <= 0) return Response.json({ error: 'id inválido' }, { status: 400 })
  const db = getDb()
  const id = primaryOf(db, raw)
  const person = head(db, id)
  if (!person) return Response.json({ error: 'pessoa não encontrada' }, { status: 404 })

  if (kind === 'pessoa') {
    return Response.json({ person, channels: loadPerson(db, id)!.channels.map((c) => c.label) })
  }
  if (kind === 'relacao') {
    return Response.json({ person, dynamics: relationshipDynamics(db, id) })
  }
  if (kind === 'rota') {
    const r = pathTo(db, { id }) as ReturnType<typeof pathTo> & { error?: string }
    if ('error' in r && r.error) return Response.json({ error: r.error }, { status: 404 })
    const intro = (r.introducers ?? []).slice(0, 4).map((i) => ({ ...head(db, i.id)!, how: i.how }))
    return Response.json({ person, direct: r.direct, advice: r.advice, introducers: intro })
  }
  return Response.json({ error: 'tipo desconhecido' }, { status: 400 })
}
