import { getDb } from '@/lib/db'
import { listPeople, runManualNetwork } from '@/lib/manual-network'
import { manualPeopleLayout } from '@/lib/manual-map'
import type { PeopleLens } from '@/lib/people-layout'

export const dynamic = 'force-dynamic'

/** Layout do modo Expandida (posições prontas; o navegador só desenha). */
export function GET(req: Request) {
  return runManualNetwork(async () => {
    const l = new URL(req.url).searchParams.get('lens')
    const lens: PeopleLens = l === 'proximo' || l === 'conhecido' ? l : 'todos'
    return Response.json(manualPeopleLayout(await listPeople(getDb()), lens))
  })
}
