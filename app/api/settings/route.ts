import { getDb } from '@/db'
import { fetchPlan } from '@/lib/plan'
import { anthropicKey, getSetting, isLicense, kithLicense, maskKey, setSetting } from '@/lib/settings'
import { reportUsage } from '@/lib/usage-report'
import { after } from 'next/server'

export const dynamic = 'force-dynamic'

export async function GET() {
  const db = getDb()
  return Response.json({
    anthropicKey: maskKey(anthropicKey(db)),
    fromEnv: !getSetting(db, 'anthropic_api_key') && !!process.env.ANTHROPIC_API_KEY,
    hasLicense: !!kithLicense(db),
  })
}

/**
 * { anthropicKey: "sk-ant-..." | null } salva (ou apaga) a chave.
 * { kithLicense: "k1...." | null } liga (ou tira) a conta do Kith neste Mac. Antes de salvar, confere no
 * servidor do Kith que a licença é de uma conta; se o servidor estiver fora, salva assim mesmo.
 */
export async function PUT(req: Request) {
  const db = getDb()
  const body = (await req.json().catch(() => ({}))) as { anthropicKey?: string | null; kithLicense?: string | null }

  if ('kithLicense' in body) {
    const license = body.kithLicense?.trim() || null
    if (license && !isLicense(license)) return Response.json({ error: 'isso não parece um código de ativação do Kith (k1.…)' }, { status: 400 })
    if (license) {
      const check = await fetchPlan(license)
      if (!check.ok && check.invalid) return Response.json({ error: check.error }, { status: 400 })
      setSetting(db, 'kith_license', license)
      after(() => reportUsage(db, { force: true }))
      // firstRun: ainda não importou nada (o app de Mac abre direto no importar depois do primeiro login)
      const firstRun = !db.prepare(`SELECT 1 FROM contact LIMIT 1`).get()
      return Response.json({ ok: true, plan: check.ok ? check.plan : null, warning: check.ok ? null : check.error, firstRun })
    }
    setSetting(db, 'kith_license', null)
    return Response.json({ ok: true, plan: null })
  }

  const key = body.anthropicKey?.trim() || null
  if (key && !/^sk-ant-[\w-]{20,}$/.test(key)) return Response.json({ error: 'isso não parece uma chave da Anthropic (sk-ant-…)' }, { status: 400 })
  setSetting(db, 'anthropic_api_key', key)
  return Response.json({ ok: true, anthropicKey: maskKey(key) })
}
