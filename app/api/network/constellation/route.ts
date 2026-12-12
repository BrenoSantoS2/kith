import { getDb } from '@/lib/db'
import { listPeople, listTags, runManualNetwork } from '@/lib/manual-network'
import { manualPeopleLayout } from '@/lib/manual-map'
import type { PeopleLens } from '@/lib/people-layout'

export const dynamic = 'force-dynamic'

/** Layout do modo Expandida (posições prontas; o navegador só desenha). */
export function GET(req: Request) {
  return runManualNetwork(async () => {
    const l = new URL(req.url).searchParams.get('lens')
    const lens: PeopleLens = l === 'proximo' || l === 'conhecido' ? l : 'todos'
    const db = getDb()
    const [people, tags] = await Promise.all([listPeople(db), listTags(db)])
    return Response.json(manualPeopleLayout(people, lens, tags))
  })
}
