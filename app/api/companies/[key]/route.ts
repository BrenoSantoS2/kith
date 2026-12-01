import { getDb, refreshStats } from '@/db'
import { loadCompany, setCompanyDomain, setCompanySector } from '@/lib/companies'
import { cleanDomain } from '@/db/logos'

export const dynamic = 'force-dynamic'

export async function GET(_: Request, { params }: { params: Promise<{ key: string }> }) {
  const c = loadCompany(getDb(), decodeURIComponent((await params).key))
  return c ? Response.json(c) : Response.json({ error: 'empresa não encontrada' }, { status: 404 })
}

/** { sector, subsector? } corrige o setor ({ sector: null } = automático); { domain } define o domínio do logo ({ domain: null } = automático). */
export async function POST(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const key = decodeURIComponent((await params).key)
  const db = getDb()
  if (!db.prepare(`SELECT 1 FROM company WHERE key = ?`).get(key)) return Response.json({ error: 'empresa não encontrada' }, { status: 404 })
  const body = (await req.json().catch(() => ({}))) as { sector?: string | null; subsector?: string | null; domain?: string | null }
  try {
    if ('domain' in body) {
      const d = body.domain === 'none' ? 'none' : body.domain ? cleanDomain(body.domain) : null
      if (body.domain && !d) throw new Error('domínio inválido (ex.: btgpactual.com)')
      setCompanyDomain(db, key, d)
    }
    if ('sector' in body) setCompanySector(db, key, body.sector ?? null, body.subsector ?? null)
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 })
  }
  refreshStats(db)
  return Response.json({ ok: true })
}
