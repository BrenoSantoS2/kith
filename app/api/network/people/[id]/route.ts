import { getDb } from '@/db'
import { parsePersonId, readJsonObject, runManualNetwork, updatePerson } from '@/lib/manual-network'

export const dynamic = 'force-dynamic'

export function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return runManualNetwork(async () => {
    const { id } = await params
    const person = updatePerson(getDb(), parsePersonId(id), await readJsonObject(req))
    return Response.json({ person })
  })
}
