'use client'
// Primeira vez: o Kith pede uma conta (login com Google) antes de abrir. A conta grátis já vem com um pouco da
// IA do Kith por mês; é ela que o servidor usa pra contar as perguntas. O login acontece no navegador (o Google
// não deixa entrar de dentro do app) e volta pelo link kith://activate, que o app de Mac trata (desktop/main.cjs).
import { ArrowUpRight, Lock } from 'lucide-react'
import { useEffect, useState } from 'react'
import { GoogleIcon } from '@/components/google-icon'
import { KITH_API } from '@/lib/settings'
import { KithMarkGlare } from './kith-mark-glare'
import { StatusButton, type Status } from './status-button'
import { useDevice } from './shell/platform'
import './welcome.css'

export default function Welcome() {
  const device = useDevice()
  const [waiting, setWaiting] = useState(false)
  const [code, setCode] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState<string | null>(null)

  // enquanto o login roda no navegador: quando a licença chegar (pelo link kith://), abre o app
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(async () => {
      const s = (await fetch('/api/settings', { cache: 'no-store' }).then((r) => r.json()).catch(() => null)) as { hasLicense?: boolean } | null
      if (s?.hasLicense) window.location.href = '/'
    }, 2000)
    return () => clearInterval(t)
  }, [waiting])

  async function activate() {
    const license = code.trim()
    if (!license) return
    setStatus('processing'); setError(null)
    const res = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kithLicense: license }) })
    const body = (await res.json().catch(() => ({}))) as { error?: string }
    if (!res.ok) { setStatus('idle'); setError(body.error ?? 'não deu pra ativar'); return }
    setStatus('success')
    setTimeout(() => { window.location.href = '/' }, 700)
  }

  return (
    <div className="kw">
      <div className="kw__col">
        <KithMarkGlare height={128} className="kw__mark" />
        <h1 className="kw__title">Boas-vindas ao Kith</h1>
        <p className="kw__lead">O mapa de quem você conhece de verdade, montado a partir das suas conversas.</p>

        <div className="kw__card" data-waiting={waiting || undefined}>
          {!waiting ? (
            <>
              {/* abre no navegador: o link sai do app pelo setWindowOpenHandler */}
              <a className="kw__google" href={`${KITH_API}/api/auth/google`} target="_blank" rel="noreferrer" onClick={() => setWaiting(true)}>
                <GoogleIcon size={18} />Entrar com o Google
              </a>
              <p className="kw__free">
                <b>Grátis pra começar.</b> A conta já vem com 20 perguntas rápidas e 1 investigação a fundo por mês na IA do Kith.
              </p>
            </>
          ) : (
            <div className="kw__wait">
              <span className="kw__spin" aria-hidden />
              <div>
                <b>Termine o login no navegador.</b>
                <p>Quando ele pedir, clique em <b>abrir no kith</b> e o app abre já com a sua conta.</p>
              </div>
            </div>
          )}

          <details className="kw__code" open={waiting && !!error ? true : undefined}>
            <summary>{waiting ? 'O navegador não abriu o app? Cole o código' : 'Já tem um código de ativação?'}</summary>
            <form className="kw__code-row" onSubmit={(e) => { e.preventDefault(); void activate() }}>
              <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="k1.…" autoComplete="off" spellCheck={false} aria-label="Código de ativação" />
              <StatusButton className="shrink-0 self-stretch !px-5" status={status} disabled={!code.trim()} onClick={() => void activate()}
                labels={{ idle: 'ativar', processing: 'ativando', success: 'pronto' }} />
            </form>
            {error && <p className="kw__error">{error}</p>}
          </details>
          {waiting && <button type="button" className="kw__again" onClick={() => setWaiting(false)}>voltar</button>}
        </div>

        <p className="kw__privacy">
          <Lock size={13} aria-hidden />
          Suas conversas e a sua rede ficam só no seu {device}. A conta guarda só o seu nome e email.
          <a href={`${KITH_API}/privacidade`} target="_blank" rel="noreferrer">privacidade<ArrowUpRight size={12} /></a>
        </p>
      </div>
    </div>
  )
}
