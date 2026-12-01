import { getDb } from '@/db'

export const dynamic = 'force-dynamic'

/** Um anexo de imagem da conversa, pra tela: n = posição da mensagem na conversa, b = posição do bloco. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const q = new URL(req.url).searchParams
  const n = Number(q.get('n')), b = Number(q.get('b'))
  if (![n, b].every((x) => Number.isInteger(x) && x >= 0)) return new Response(null, { status: 400 })
  const row = getDb().prepare(`SELECT content_json FROM chat_message WHERE chat_id = ? ORDER BY id LIMIT 1 OFFSET ?`).get(Number(id), n) as { content_json: string } | undefined
  const block = row ? (JSON.parse(row.content_json) as { type?: string; source?: { type?: string; media_type?: string; data?: string } }[])[b] : null
  if (block?.type !== 'image' || block.source?.type !== 'base64' || !block.source.data || !block.source.media_type?.startsWith('image/')) return new Response(null, { status: 404 })
  return new Response(Buffer.from(block.source.data, 'base64'), {
    headers: { 'Content-Type': block.source.media_type, 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff' },
  })
}
