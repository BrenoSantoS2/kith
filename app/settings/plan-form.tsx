'use client'
import { ArrowUpRight, Check, Telescope, Zap, type LucideIcon } from 'lucide-react'
import { GoogleIcon } from '@/components/google-icon'
import { KITH_API } from '@/lib/settings'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { Plan } from '@/lib/plan'
import { StatusButton, type Status } from '../status-button'
import { useDevice } from '../shell/platform'

// Conta do Kith: mostra o plano (grátis, Pro ou Max) e o consumo do mês, ou o login quando o Mac está sem conta.
// A licença chega sozinha pelo link kith://activate: depois de entrar com Google (primeira vez no app ou /entrar do
// site) ou de pagar (página /obrigado). Colar o código fica como plano B.

/** Consumo de uma cota: número grande, "de N" e a barra. Sem quota, é "à vontade" (rápidas nos planos pagos). */
function Meter({ Icon, label, used, quota }: { Icon: LucideIcon; label: string; used: number; quota: number | null }) {
  const pct = quota ? Math.min(100, Math.round((used / quota) * 100)) : 0
  return (
    <div className="ks-meter" data-full={quota != null && used >= quota ? '' : undefined}>
      <span className="ks-meter__label"><Icon size={14} aria-hidden />{label}</span>
      <span className="ks-meter__value"><b>{used}</b>{quota != null ? <> de {quota}</> : <> · à vontade</>}</span>
      {quota != null && <span className="ks-meter__bar" aria-hidden><span style={{ width: `${pct}%` }} /></span>}
    </div>
  )
}

export default function PlanForm({ hasLicense, plan, error, justActivated }: {
  hasLicense: boolean; plan: Plan | null; error: string | null; justActivated: boolean
}) {
  const device = useDevice()
  const [value, setValue] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(justActivated ? { ok: true, text: `Conta ligada neste ${device}. A IA do Kith já está no chat.` } : null)
  const router = useRouter()

  async function save(license: string | null) {
    setBusy(true); setMsg(null)
    if (license) setStatus('processing')
    const res = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kithLicense: license }) })
    const body = (await res.json().catch(() => ({}))) as { error?: string; warning?: string | null }
    setBusy(false)
    if (!res.ok) { setStatus('idle'); setMsg({ ok: false, text: body.error ?? 'não deu pra ativar' }); return }
    setValue('')
    if (license) { setStatus('success'); setTimeout(() => setStatus('idle'), 1400); setMsg({ ok: true, text: body.warning ? `Conta ligada. (${body.warning})` : `Conta ligada neste ${device}.` }) }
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

  const note = msg && (
    <p className="ks-msg" data-ok={msg.ok || undefined}>{msg.ok && <Check size={14} aria-hidden />}{msg.text}</p>
  )

  if (hasLicense) {
    const free = !!plan && !plan.active
    return (
      <>
        {note}
        <div className="ks-plan">
          <div className="ks-plan__top">
            <div>
              <span className="ks-plan__eyebrow">Seu plano</span>
              <b className="ks-plan__name">{plan ? (free ? 'Grátis' : plan.planLabel) : '—'}</b>
            </div>
            {plan && <span className="ks-status"><span className="ks-status__dot" aria-hidden />IA do Kith ligada</span>}
          </div>
          {plan ? (
            <>
              <div className="ks-meters">
                {/* no grátis as duas cotas contam; nos pagos as rápidas são à vontade (o limite justo fica nos termos) */}
                <Meter Icon={Zap} label="Perguntas rápidas" used={plan.quickUsed ?? 0} quota={free ? plan.quickQuota ?? 0 : null} />
                <Meter Icon={Telescope} label="Investigações a fundo" used={plan.used} quota={plan.quota} />
              </div>
              <p className="ks-plan__foot">Renova em {plan.renews}</p>
            </>
          ) : (
            <p className="ks-plan__error">{error ?? 'Não deu pra consultar a sua conta agora.'}</p>
          )}
        </div>

        {free && (
          // abrem no navegador: o pagamento é no site, com a mesma conta Google
          <div className="ks-upsell">
            <div className="ks-upsell__row">
              <div>
                <span className="ks-upsell__eyebrow">Kith Pro</span>
                <b className="ks-upsell__title">Pergunte à vontade.</b>
                <p className="ks-upsell__text">Perguntas rápidas sem limite e 20 investigações a fundo por mês.</p>
              </div>
              <p className="ks-upsell__price"><b>US$10</b>/mês</p>
            </div>
            <div className="ks-upsell__actions">
              <a className="ks-upsell__cta" href={`${KITH_API}/api/auth/google?plan=pro`} target="_blank" rel="noreferrer">assinar o pro</a>
              <a className="ks-upsell__alt" href={`${KITH_API}/api/auth/google?plan=max`} target="_blank" rel="noreferrer">ou o Max, com 100 investigações · US$25<ArrowUpRight size={13} aria-hidden /></a>
            </div>
          </div>
        )}
        {plan && !free && (
          <div className="ks-actions">
            <button type="button" className="btn" disabled={busy} onClick={openPortal}>gerenciar assinatura<ArrowUpRight size={14} aria-hidden /></button>
          </div>
        )}

        <p className="ks-account">
          {plan?.email ? <>Conectado como <b>{plan.email}</b></> : `Conta do Kith ligada neste ${device}`}
          <span aria-hidden>·</span>
          <button type="button" className="ks-link" disabled={busy} onClick={() => save(null)}>sair da conta neste {device === 'Mac' ? 'mac' : 'computador'}</button>
        </p>
      </>
    )
  }

  return (
    <>
      {note}
      <div className="ks-plan">
        <b className="ks-plan__name ks-plan__name--sm">Sem conta do Kith neste {device}</b>
        <p className="ks-plan__text">Entre com o Google pra usar a IA do Kith. A conta grátis já vem com 20 perguntas rápidas e 1 investigação a fundo por mês.</p>
        {/* abre no navegador: o login do Google não funciona dentro do app, e o site devolve o Kith já ativado */}
        <a className="btn btn-primary ks-google" href={`${KITH_API}/api/auth/google`} target="_blank" rel="noreferrer"><GoogleIcon />entrar com google</a>
        <details className="ks-code">
          <summary>Tenho um código de ativação</summary>
          <form className="ks-code__row" onSubmit={(e) => { e.preventDefault(); if (value.trim()) void save(value.trim()) }}>
            <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="k1.…" autoComplete="off" spellCheck={false} aria-label="Código de ativação" />
            <StatusButton className="shrink-0 self-stretch !px-5" status={status} disabled={busy || !value.trim()} onClick={() => { if (value.trim()) void save(value.trim()) }}
              labels={{ idle: 'ativar', processing: 'ativando', success: 'pronto' }} />
          </form>
        </details>
      </div>
    </>
  )
}
