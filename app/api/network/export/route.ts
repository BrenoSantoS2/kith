import { getDb } from '@/lib/db'
import { exportNetwork, runManualNetwork } from '@/lib/manual-network'

export const dynamic = 'force-dynamic'

/** Backup: todas as fichas e anotações num JSON para baixar. */
export function GET() {
  return runManualNetwork(async () => {
    const data = await exportNetwork(getDb())
    const day = data.exportedAt.slice(0, 10)
    return new Response(JSON.stringify(data, null, 2), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="kith-rede-${day}.json"`,
        'cache-control': 'no-store',
      },
    })
  })
}
