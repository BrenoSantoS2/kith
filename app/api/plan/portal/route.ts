import { getDb } from '@/db'
import { portalUrl } from '@/lib/plan'
import { kithLicense } from '@/lib/settings'

export const dynamic = 'force-dynamic'

/** POST → { url } do portal do Stripe (trocar cartão, mudar de plano, cancelar). */
export async function POST() {
  const license = kithLicense(getDb())
  if (!license) return Response.json({ error: 'nenhum plano ativo neste Mac' }, { status: 400 })
  const url = await portalUrl(license)
  if (!url) return Response.json({ error: 'não deu pra abrir o portal agora' }, { status: 502 })
  return Response.json({ url })
}
