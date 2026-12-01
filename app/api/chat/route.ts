import { getDb } from '@/db'
import { NDJSON, startRun, streamRun } from '@/lib/chat/runs'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** { chatId?, text, mode? } → NDJSON com os eventos do turno (texto, ferramentas, fim). mode: 'rapido' (padrão) ou 'fundo'. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { chatId?: number | null; text?: string; mode?: string }
  const text = (body.text ?? '').trim().slice(0, 8000)
  if (!text) return Response.json({ error: 'mensagem vazia' }, { status: 400 })
  let run
  try { run = startRun(getDb(), body.chatId ?? null, text, body.mode === 'fundo' ? 'fundo' : 'rapido') } catch (e) { return Response.json({ error: (e as Error).message }, { status: 409 }) }
  // o turno roda no servidor até o fim; se a tela sair, só esse stream fecha
  return new Response(streamRun(run, req.signal), { headers: NDJSON })
}

export async function GET() {
  const chats = getDb().prepare(`SELECT id, title, updated_at updatedAt FROM chat ORDER BY updated_at DESC LIMIT 100`).all()
  return Response.json({ chats })
}
