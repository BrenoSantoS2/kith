import { getDb } from '@/db'
import { photoResponse } from '@/lib/photo'

export const dynamic = 'force-dynamic'

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return photoResponse(getDb(), Number(id))
}
