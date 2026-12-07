import { getDb } from '@/db'
import { listPeople } from '@/lib/manual-network'
import { manualPeopleLayout } from '@/lib/manual-map'
import type { PeopleLens } from '@/lib/people-layout'

export const dynamic = 'force-dynamic'

/** Layout do modo Expandida, só com a rede manual (posições prontas; o navegador só desenha). */
export async function GET(req: Request) {
  const l = new URL(req.url).searchParams.get('lens')
  const lens: PeopleLens = l === 'proximo' || l === 'conhecido' ? l : 'todos'
  return Response.json(manualPeopleLayout(listPeople(getDb()), lens))
}
