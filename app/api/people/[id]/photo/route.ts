// Foto pelo id da pessoa (o mesmo do link /contacts/ID), pra quem não tem o photo_id em mãos (ex.: links do chat).
import { getDb } from '@/db'
import { personPhotoId, photoResponse } from '@/lib/photo'

export const dynamic = 'force-dynamic'

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const db = getDb()
  const photoId = personPhotoId(db, Number(id))
  return photoId ? photoResponse(db, photoId) : new Response(null, { status: 404 })
}
