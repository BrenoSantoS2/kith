'use client'
import { ArrowUpRight, Sparkles } from 'lucide-react'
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
            <p className="label mt-2">{plan.used} de {plan.quota} perguntas este mês · renova em {plan.renews}{plan.email ? ` · ${plan.email}` : ''}</p>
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

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" width={16} height={16} aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}
