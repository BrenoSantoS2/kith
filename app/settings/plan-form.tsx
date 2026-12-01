'use client'
import { ArrowUpRight, Sparkles } from 'lucide-react'
import { GoogleIcon } from '@/components/google-icon'
import { KITH_API } from '@/lib/settings'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { Plan } from '@/lib/plan'
import { StatusButton, type Status } from '../status-button'

// Conta do Kith: mostra o plano (grátis, Pro ou Max) e o consumo do mês, ou o campo pra colar o código de ativação.
// O código chega sozinho pelo link kith://activate: depois de entrar com Google (primeira vez no app ou /entrar do
// site) ou de pagar (página /obrigado). Colar o código fica como plano B.

export default function PlanForm({ hasLicense, plan, error, justActivated }: {
  hasLicense: boolean; plan: Plan | null; error: string | null; justActivated: boolean
}) {
  const [value, setValue] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(justActivated ? { ok: true, text: 'Conta ligada neste Mac. A IA do Kith já está no chat.' } : null)
  const router = useRouter()

  async function save(license: string | null) {
    setBusy(true); setMsg(null)
    if (license) setStatus('processing')
    const res = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kithLicense: license }) })
    const body = (await res.json().catch(() => ({}))) as { error?: string; warning?: string | null }
    setBusy(false)
    if (!res.ok) { setStatus('idle'); setMsg({ ok: false, text: body.error ?? 'não deu pra ativar' }); return }
    setValue('')
    if (license) { setStatus('success'); setTimeout(() => setStatus('idle'), 1400); setMsg({ ok: true, text: body.warning ? `Ativado. (${body.warning})` : 'Conta ligada neste Mac.' }) }
    // sem conta (e sem chave), o app volta pra tela de entrar
    else { window.location.href = '/'; return }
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
    const free = plan && !plan.active
    const bar = (used: number, quota: number) => (
      <div className="mt-2 h-1.5 overflow-hidden rounded-pill bg-stone-200">
        <div className="h-full rounded-pill bg-metal-700" style={{ width: `${quota ? Math.min(100, Math.round((used / quota) * 100)) : 0}%` }} />
      </div>
    )
    return (
      <div className="mt-5">
        {plan ? (
          <div className="rounded-[var(--radius-md)] border border-border bg-stone-100 p-4">
            <div className="flex items-center gap-2 text-[15px] font-semibold text-ink">
              <Sparkles size={16} className="text-metal-600" />{free ? 'Conta grátis' : `Kith ${plan.planLabel} ativo`}
              <span className="chip ml-auto">ia do kith ligada</span>
            </div>
            {/* no grátis as duas cotas importam; nos pagos, as rápidas são à vontade (limite justo) */}
            {free && <><p className="label mt-4">{plan.quickUsed ?? 0} de {plan.quickQuota} perguntas rápidas este mês</p>{bar(plan.quickUsed ?? 0, plan.quickQuota ?? 0)}</>}
            <p className="label mt-4">{plan.used} de {plan.quota} {plan.quota === 1 ? 'investigação a fundo' : 'investigações a fundo'} este mês</p>
            {bar(plan.used, plan.quota)}
            {!free && <p className="label mt-2">perguntas rápidas: {plan.quickUsed ?? 0}{plan.quickQuota ? ` de ${plan.quickQuota} (uso justo)` : ' · à vontade'}</p>}
            <p className="label mt-2">renova em {plan.renews}{plan.email ? ` · ${plan.email}` : ''}</p>
          </div>
        ) : (
          <p className="text-[14px] text-danger">{error ?? 'Não deu pra consultar a sua conta agora.'}</p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {free
            ? <>
              {/* abrem no navegador: o pagamento é no site, com a mesma conta Google */}
              <a className="btn btn-primary" href={`${KITH_API}/api/auth/google?plan=pro`} target="_blank" rel="noreferrer">assinar o pro · US$10</a>
              <a className="btn" href={`${KITH_API}/api/auth/google?plan=max`} target="_blank" rel="noreferrer">assinar o max · US$25</a>
            </>
            : plan && <button type="button" className="btn" disabled={busy} onClick={openPortal}>gerenciar assinatura<ArrowUpRight size={14} /></button>}
          <button type="button" className="btn" disabled={busy} onClick={() => save(null)}>sair da conta neste mac</button>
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

