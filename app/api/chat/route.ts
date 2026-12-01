import { getDb } from '@/db'
import { loadMessages } from '@/lib/chat/agent'
import { attachSize, AttachmentError, historyAttachSize, MAX_CHAT_ATTACH, parseAttachments } from '@/lib/chat/attachments'
import { NDJSON, startRun, streamRun } from '@/lib/chat/runs'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** { chatId?, text, mode?, files? } → NDJSON com os eventos do turno (texto, ferramentas, fim).
 *  mode: 'rapido' (padrão) ou 'fundo'. files: [{ name, kind: 'image' | 'pdf' | 'text', data }] (base64, ou o texto puro). */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { chatId?: number | null; text?: string; mode?: string; files?: unknown }
  const text = (body.text ?? '').trim().slice(0, 8000)
  let files
  try { files = parseAttachments(body.files) } catch (e) {
    if (e instanceof AttachmentError) return Response.json({ error: e.message }, { status: 400 })
    throw e
  }
  if (!text && !files.length) return Response.json({ error: 'mensagem vazia' }, { status: 400 })
  const db = getDb()
  if (files.length && body.chatId != null && historyAttachSize(loadMessages(db, body.chatId)) + attachSize(files) > MAX_CHAT_ATTACH) {
    return Response.json({ error: 'Essa conversa já tem anexos demais. Comece uma conversa nova pra mandar esses arquivos.' }, { status: 413 })
  }
  let run
  try { run = startRun(db, body.chatId ?? null, text, body.mode === 'fundo' ? 'fundo' : 'rapido', files) } catch (e) { return Response.json({ error: (e as Error).message }, { status: 409 }) }
  // o turno roda no servidor até o fim; se a tela sair, só esse stream fecha
  return new Response(streamRun(run, req.signal), { headers: NDJSON })
}

export async function GET() {
  const chats = getDb().prepare(`SELECT id, title, updated_at updatedAt FROM chat ORDER BY updated_at DESC LIMIT 100`).all()
  return Response.json({ chats })
}
