import { getDb } from '@/db'
import { peopleLayout, type PeopleLens } from '@/lib/people-layout'

export const dynamic = 'force-dynamic'

/** Layout do modo Pessoas (posições prontas; o navegador só desenha). */
export async function GET(req: Request) {
  const l = new URL(req.url).searchParams.get('lens')
  const lens: PeopleLens = l === 'proximo' || l === 'todos' ? l : 'conhecido'
  return Response.json(peopleLayout(getDb(), lens))
}
