'use client'
import { ArrowUpRight, Sparkles } from 'lucide-react'
import { GoogleIcon } from '@/components/google-icon'
import { KITH_API } from '@/lib/settings'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { Plan } from '@/lib/plan'
import { StatusButton, type Status } from '../status-button'

// Plano pago: mostra o plano ativo e o consumo do mês, ou o campo pra colar o código de ativação.
// O código chega sozinho pelo link kith://activate: depois de pagar (página /obrigado do site) ou de entrar com
// Google no site (/entrar), que é como se ativa num Mac novo. Colar o código fica como plano B.

export default function PlanForm({ hasLicense, plan, error, justActivated }: {
  hasLicense: boolean; plan: Plan | null; error: string | null; justActivated: boolean
}) {
  const [value, setValue] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(justActivated ? { ok: true, text: 'Plano ativado neste Mac. A IA do Kith já está ligada no chat.' } : null)
  const router = useRouter()

  async function save(license: string | null) {
    setBusy(true); setMsg(null)
    if (license) setStatus('processing')
    const res = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kithLicense: license }) })
    const body = (await res.json().catch(() => ({}))) as { error?: string; warning?: string | null }
    setBusy(false)
    if (!res.ok) { setStatus('idle'); setMsg({ ok: false, text: body.error ?? 'não deu pra ativar' }); return }
    setValue('')
    if (license) { setStatus('success'); setTimeout(() => setStatus('idle'), 1400); setMsg({ ok: true, text: body.warning ? `Ativado. (${body.warning})` : 'Plano ativado neste Mac.' }) }
    else setMsg({ ok: true, text: 'Plano desativado neste Mac. A assinatura continua ativa; pra cancelar, use "gerenciar assinatura".' })
    router.refresh()
  }

  async function openPortal() {
    setBusy(true)
    const res = await fetch('/api/plan/portal', { method: 'POST' })
    const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string }
    setBusy(false)
    if (body.url) window.open(body.url, '_blank')
    else setMsg({ ok: false, text: body.error ?? 'não deu pra abrir o portal' })
  }

  if (hasLicense) {
    const pct = plan && plan.quota ? Math.min(100, Math.round((plan.used / plan.quota) * 100)) : 0
    return (
      <div className="mt-5">
        {plan?.active ? (
          <div className="rounded-[var(--radius-md)] border border-border bg-stone-100 p-4">
            <div className="flex items-center gap-2 text-[15px] font-semibold text-ink">
              <Sparkles size={16} className="text-metal-600" />Kith {plan.planLabel} ativo
              <span className="chip ml-auto">ia do kith ligada</span>
            </div>
            <div className="mt-4 h-1.5 overflow-hidden rounded-pill bg-stone-200">
              <div className="h-full rounded-pill bg-metal-700" style={{ width: `${pct}%` }} />
            </div>
            <p className="label mt-2">{plan.used} de {plan.quota} investigações a fundo este mês · renova em {plan.renews}{plan.email ? ` · ${plan.email}` : ''}</p>
            <p className="label mt-1">perguntas rápidas: {plan.quickUsed ?? 0}{plan.quickQuota ? ` de ${plan.quickQuota} (uso justo)` : ' · à vontade'}</p>
          </div>
        ) : (
          <p className="text-[14px] text-danger">{error ?? 'Essa assinatura não está ativa. O chat volta a usar a sua chave da Anthropic, se houver.'}</p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn" disabled={busy} onClick={openPortal}>gerenciar assinatura<ArrowUpRight size={14} /></button>
          <button type="button" className="btn" disabled={busy} onClick={() => save(null)}>desativar neste mac</button>
        </div>
        {msg && <p className={`mt-3 text-[14px] ${msg.ok ? 'text-metal-700' : 'text-danger'}`}>{msg.text}</p>}
      </div>
    )
  }

  return (
    <div className="mt-5">
      {/* abre no navegador: o login do Google não funciona dentro do app, e o site devolve o Kith já ativado */}
      <a className="btn btn-primary gap-2" href={`${KITH_API}/api/auth/google`} target="_blank" rel="noreferrer">
        <GoogleIcon />entrar com google
      </a>
      <p className="label mb-2 mt-5">ou cole o código de ativação</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (value.trim()) void save(value.trim()) }}>
        <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="código de ativação: k1.…" autoComplete="off" spellCheck={false}
          className="min-w-0 flex-1 rounded-pill border border-border bg-stone-50 px-4 py-2.5 font-mono text-[14px] outline-none focus:border-border-strong" />
        <StatusButton className="shrink-0 self-stretch !px-5" status={status} disabled={busy || !value.trim()} onClick={() => { if (value.trim()) void save(value.trim()) }}
          labels={{ idle: 'Ativar', processing: 'ativando', success: 'ativado' }} />
      </form>
      {msg && <p className={`mt-2 text-[14px] ${msg.ok ? 'text-metal-700' : 'text-danger'}`}>{msg.text}</p>}
    </div>
  )
}

