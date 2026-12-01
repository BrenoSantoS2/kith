import { KITH_API } from './settings'

// Conta e plano (grátis, Pro ou Max): conversa com o servidor do Kith (kithapp.co), que consulta o Stripe.
// O app guarda só a licença; plano, cota e consumo vêm sempre do servidor.

export type Plan = {
  active: boolean // assinatura paga; false = conta grátis
  plan: 'pro' | 'max' | 'free' | null
  planLabel: string | null
  used: number // investigações a fundo no mês
  quota: number
  quickUsed?: number // perguntas rápidas no mês (limite de uso justo)
  quickQuota?: number
  renews: string
  email: string | null
}

export type PlanResult = { ok: true; plan: Plan } | { ok: false; error: string; invalid?: boolean }

export async function fetchPlan(license: string): Promise<PlanResult> {
  try {
    const res = await fetch(`${KITH_API}/api/me`, { headers: { 'x-kith-license': license }, cache: 'no-store', signal: AbortSignal.timeout(10_000) })
    const body = (await res.json().catch(() => ({}))) as Plan & { error?: string }
    if (res.status === 401 || res.status === 404) return { ok: false, error: 'Licença inválida ou de outra conta.', invalid: true }
    if (!res.ok) return { ok: false, error: body.error ?? `o servidor do Kith respondeu ${res.status}` }
    return { ok: true, plan: body }
  } catch {
    return { ok: false, error: 'Sem conexão com o servidor do Kith agora.' }
  }
}

/** Link do portal do Stripe (trocar cartão, mudar de plano, cancelar). */
export async function portalUrl(license: string): Promise<string | null> {
  try {
    const res = await fetch(`${KITH_API}/api/portal`, { method: 'POST', headers: { 'x-kith-license': license }, signal: AbortSignal.timeout(10_000) })
    const body = (await res.json().catch(() => ({}))) as { url?: string }
    return res.ok && body.url ? body.url : null
  } catch {
    return null
  }
}
