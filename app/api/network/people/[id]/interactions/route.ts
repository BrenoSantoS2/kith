import { getDb } from '@/lib/db'
import { addInteraction, listInteractions, parsePersonId, readJsonObject, runManualNetwork } from '@/lib/manual-network'

export const dynamic = 'force-dynamic'

export function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return runManualNetwork(async () => {
    const { id } = await params
    return Response.json({ interactions: await listInteractions(getDb(), parsePersonId(id)) })
  })
}

export function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return runManualNetwork(async () => {
    const { id } = await params
    const interaction = await addInteraction(getDb(), parsePersonId(id), await readJsonObject(req))
    return Response.json({ interaction }, { status: 201 })
  })
}
