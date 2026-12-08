import { getDb } from '@/lib/db'
import { createPerson, listPeople, readJsonObject, runManualNetwork } from '@/lib/manual-network'

export const dynamic = 'force-dynamic'

export function GET() {
  return runManualNetwork(async () => Response.json({ people: await listPeople(getDb()) }))
}

export function POST(req: Request) {
  return runManualNetwork(async () => {
    const person = await createPerson(getDb(), await readJsonObject(req))
    return Response.json({ person }, { status: 201 })
  })
}
