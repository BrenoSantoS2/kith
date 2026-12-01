import { getDb } from '@/db'
import { anthropicKey, getSetting, maskKey, setSetting } from '@/lib/settings'

export const dynamic = 'force-dynamic'

export async function GET() {
  const db = getDb()
  return Response.json({ anthropicKey: maskKey(anthropicKey(db)), fromEnv: !getSetting(db, 'anthropic_api_key') && !!process.env.ANTHROPIC_API_KEY })
}

/** { anthropicKey: "sk-ant-..." | null } salva (ou apaga) a chave. */
export async function PUT(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { anthropicKey?: string | null }
  const key = body.anthropicKey?.trim() || null
  if (key && !/^sk-ant-[\w-]{20,}$/.test(key)) return Response.json({ error: 'isso não parece uma chave da Anthropic (sk-ant-…)' }, { status: 400 })
  setSetting(getDb(), 'anthropic_api_key', key)
  return Response.json({ ok: true, anthropicKey: maskKey(key) })
}
