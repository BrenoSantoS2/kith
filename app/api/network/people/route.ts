import { getDb } from '@/db'
import { createPerson, listPeople, readJsonObject, runManualNetwork } from '@/lib/manual-network'

export const dynamic = 'force-dynamic'

export function GET() {
  return runManualNetwork(() => Response.json({ people: listPeople(getDb()) }))
}

export function POST(req: Request) {
  return runManualNetwork(async () => {
    const person = createPerson(getDb(), await readJsonObject(req))
    return Response.json({ person }, { status: 201 })
  })
}
