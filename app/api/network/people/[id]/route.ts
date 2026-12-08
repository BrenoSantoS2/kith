import { getDb } from '@/lib/db'
import { getPerson, ManualNetworkError, parsePersonId, readJsonObject, runManualNetwork, updatePerson } from '@/lib/manual-network'

export const dynamic = 'force-dynamic'

export function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return runManualNetwork(async () => {
    const { id } = await params
    const person = await getPerson(getDb(), parsePersonId(id))
    if (!person) throw new ManualNetworkError('pessoa não encontrada', 404)
    return Response.json({ person })
  })
}

export function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return runManualNetwork(async () => {
    const { id } = await params
    const person = await updatePerson(getDb(), parsePersonId(id), await readJsonObject(req))
    return Response.json({ person })
  })
}
