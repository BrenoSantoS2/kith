import { getDb } from '@/lib/db'
import { createTag, deleteTag, listTags, readJsonObject, runManualNetwork } from '@/lib/manual-network'

export const dynamic = 'force-dynamic'

export function GET() {
  return runManualNetwork(async () => Response.json(await listTags(getDb())))
}

export function POST(req: Request) {
  return runManualNetwork(async () => {
    const tag = await createTag(getDb(), await readJsonObject(req))
    return Response.json({ tag }, { status: tag.created ? 201 : 200 })
  })
}

export function DELETE(req: Request) {
  return runManualNetwork(async () => {
    await deleteTag(getDb(), await readJsonObject(req))
    return Response.json({ ok: true })
  })
}
