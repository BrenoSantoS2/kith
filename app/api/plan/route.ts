import { getDb } from '@/db'
import { fetchPlan } from '@/lib/plan'
import { anthropicKey, kithLicense } from '@/lib/settings'

export const dynamic = 'force-dynamic'

/** GET → { deep: { used, quota } | null }: quantas investigações a fundo a conta já usou no mês, pro chat mostrar
 *  quantas sobram. null quando o chat usa a chave própria (sem cota) ou o servidor do Kith não respondeu. */
export async function GET() {
  const db = getDb()
  const license = kithLicense(db)
  if (!license || anthropicKey(db)) return Response.json({ deep: null })
  const check = await fetchPlan(license)
  if (!check.ok || !check.plan.quota) return Response.json({ deep: null })
  return Response.json({ deep: { used: check.plan.used, quota: check.plan.quota } })
}
