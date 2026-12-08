import { getDb } from '@/lib/db'
import { exportNetwork, readJsonObject, runManualNetwork } from '@/lib/manual-network'
import { parseChat, parseSession, streamAnswer } from '@/lib/ai-chat'

export const dynamic = 'force-dynamic'
// respostas longas da IA: dá folga além do padrão da Vercel
export const maxDuration = 120

export function POST(req: Request) {
  return runManualNetwork(async () => {
    const body = await readJsonObject(req)
    const turns = parseChat(body)
    const data = await exportNetwork(getDb())
    return new Response(streamAnswer(data, turns, parseSession(body.session)), {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    })
  })
}
