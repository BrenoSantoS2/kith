import { getDb } from '@/db'
import { OutlookError } from '@/lib/outlook/client'
import { syncOutlook } from '@/lib/outlook/sync'
import { reportUsage } from '@/lib/usage-report'
import { after } from 'next/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** Sincroniza agora (o botão do card). */
export async function POST() {
  const db = getDb()
  try {
    const r = await syncOutlook(db)
    if (r.status === 'failed') return Response.json({ error: (r.errors[0]?.msg ?? 'não deu pra importar').replace(/^FATAL:\s*/, '') }, { status: 400 })
    after(() => reportUsage(db, { force: true }))
    return Response.json({ ...r, errors: r.errors.slice(0, 100) })
  } catch (e) {
    return Response.json({ error: (e as Error).message, code: e instanceof OutlookError ? e.code : undefined }, { status: 400 })
  }
}
