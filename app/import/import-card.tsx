'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { ArrowsClockwise, CaretDown, GearSix, WarningCircle } from '@phosphor-icons/react'
import './import.css'

type Last = { at: string; status: string; stats: Record<string, number>; errors: { msg: string }[]; path: string } | null
export type Source = { key: string; logo: string; label: string; hint: string; placeholder: string; brand: string }

/** Nome humano de cada contador do importador (o que não estiver aqui aparece cru). */
const STAT_LABEL: Record<string, string> = {
  contacts: 'contatos', threads: 'conversas', interactions: 'interações', errors: 'erros', photos: 'fotos',
  address_book: 'na agenda do WhatsApp', skipped_sessions: 'conversas ignoradas', groups: 'grupos', chats_1to1: 'conversas 1:1',
  lid_resolved: 'IDs ocultos resolvidos', self_detected: 'você detectado', group_memberships: 'participações em grupo',
  former_memberships: 'saíram de grupos', texts: 'mensagens com texto', skipped_duplicates: 'duplicadas ignoradas',
  messages_1to1: 'mensagens 1:1', group_messages: 'mensagens em grupo', skipped_system_messages: 'avisos de sistema ignorados',
  txt_messages: 'mensagens', connections: 'conexões', messages: 'mensagens', migrated_urls: 'URLs migradas', aliased_by_name: 'perfis reconhecidos pelo nome',
  followers: 'seguidores', following: 'seguindo', mutual: 'mútuos', dm_threads: 'conversas', dm_messages: 'mensagens', dm_linked: 'DMs ligadas a perfis',
  cards: 'cartões', phones: 'telefones', emails: 'emails', contacts_cards: 'contatos', meetings: 'reuniões', meetings_too_big: 'reuniões grandes ignoradas',
  meetings_declined: 'reuniões recusadas', meetings_not_mine: 'reuniões de outra agenda', emails_sent: 'emails enviados', emails_received: 'emails recebidos',
  emails_bulk: 'newsletters/automáticos ignorados', emails_mass: 'disparos ignorados', emails_no_date: 'emails sem data', removed_automated: 'automáticos limpos',
}
const HIDDEN = new Set(['me_detected', 'me_emails', 'self_detected', 'contacts'])
/** O que entra no resumo de uma linha, em ordem de preferência. */
const SUMMARY = ['threads', 'interactions', 'connections', 'messages', 'dm_messages', 'mutual', 'meetings', 'emails_sent', 'groups', 'cards']

const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
const full = (n: number) => n.toLocaleString('pt-BR')

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' })
  if (s < 3600) return rtf.format(-Math.max(1, Math.round(s / 60)), 'minute')
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour')
  if (s < 86400 * 30) return rtf.format(-Math.round(s / 86400), 'day')
  return rtf.format(-Math.round(s / (86400 * 30)), 'month')
}

export default function ImportCard({ source, count, last }: { source: Source; count: number; last: Last }) {
  const router = useRouter()
  const [path, setPath] = useState(last?.path && source.key !== 'whatsapp' ? last.path : '')
  const [me, setMe] = useState('')
  const [busy, setBusy] = useState(false)
  const [details, setDetails] = useState(false)
  const [config, setConfig] = useState(!last)
  const wrap = useRef<HTMLDivElement>(null)
  const errWrap = useRef<HTMLDivElement>(null)
  const [errOpen, setErrOpen] = useState(false)
  useEffect(() => {
    if (!errOpen) return
    const out = (e: PointerEvent) => { if (!errWrap.current?.contains(e.target as Node)) setErrOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setErrOpen(false) }
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc) }
  }, [errOpen])
  // fecha o popover ao clicar fora ou apertar Esc
  useEffect(() => {
    if (!details) return
    const out = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setDetails(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setDetails(false) }
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc) }
  }, [details])

  async function run(p: string) {
    setBusy(true)
    try {
      const r = await fetch('/api/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: source.key, path: p, me }) })
      if (!r.ok) alert(await r.text())
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  const state = !last ? 'off' : last.status === 'ok' ? 'on' : last.status === 'failed' ? 'failed' : 'warn'
  const stateLabel = { off: 'desligado', on: 'ativo', warn: 'com erros', failed: 'falhou' }[state]
  const stats = last ? Object.entries(last.stats).filter(([k, v]) => v && !HIDDEN.has(k)) : []
  const summary = SUMMARY.filter((k) => last?.stats[k]).slice(0, 2)
  const canRun = source.key === 'whatsapp' || !!path

  return (
    <div className="ki-card" data-state={state} style={{ ['--brand' as string]: source.brand }}>
      <div className="ki-head">
        <span className="ki-logo"><img src={`/logos/${source.logo}`} alt="" /></span>
        <div className="min-w-0 flex-1">
          <div className="ki-name">{source.label}</div>
          <div className="ki-sub" suppressHydrationWarning>
            {last ? `sincronizado ${ago(last.at)}` : 'ainda não conectado'}
          </div>
        </div>
        <span className="ki-status"><span className="ki-dot" />{stateLabel}</span>
      </div>

      {last && (
        <div ref={wrap} className="ki-summary-wrap">
        <button type="button" className="ki-summary" onClick={() => setDetails((d) => !d)} aria-expanded={details}>
          <span className="ki-summary__line">
            <b>{full(count)}</b> contatos
            {summary.map((k) => <span key={k}><i>·</i><b title={full(last.stats[k])}>{compact.format(last.stats[k])}</b> {STAT_LABEL[k] ?? k}</span>)}
          </span>
          <CaretDown size={14} weight="bold" className="ki-caret" />
        </button>
      {details && stats.length > 0 && (
        <dl className="ki-stats">
          {stats.map(([k, v]) => (
            <div key={k}><dt>{STAT_LABEL[k] ?? k.replace(/_/g, ' ')}</dt><dd>{full(v)}</dd></div>
          ))}
        </dl>
      )}
        </div>
      )}


      {config && (
        <div className="ki-config">
          <p>{source.hint}</p>
          <input value={path} onChange={(e) => setPath(e.target.value)} placeholder={source.placeholder} className="field w-full font-mono !text-label" />
          {source.key !== 'vcard' && (
            <input value={me} onChange={(e) => setMe(e.target.value)} placeholder={source.key === 'linkedin' ? 'URL do seu perfil (opcional, autodetecta)' : source.key === 'google' ? 'seu email (opcional, autodetecta)' : 'seu nome nas conversas (opcional)'} className="field w-full !text-label" />
          )}
        </div>
      )}

      <div className="ki-actions">
        <button disabled={busy || !canRun} onClick={() => run(path)} className="btn btn-primary gap-2">
          <ArrowsClockwise size={14} weight="bold" className={busy ? 'animate-spin' : ''} />
          {busy ? 'importando…' : last ? 'sincronizar' : source.key === 'whatsapp' ? 'conectar WhatsApp Desktop' : 'importar'}
        </button>
        {last && (
          <button type="button" onClick={() => setConfig((c) => !c)} className="ki-ghost" aria-expanded={config}>
            <GearSix size={14} weight="fill" /> {config ? 'fechar' : 'outra fonte'}
          </button>
        )}
        {last && last.errors.length > 0 && (
          <div ref={errWrap} className="ki-err">
            <button type="button" className="ki-err__pill" onClick={() => setErrOpen((o) => !o)} aria-expanded={errOpen}>
              <WarningCircle size={13} weight="fill" /> {last.errors.length} {last.errors.length === 1 ? 'erro' : 'erros'}
            </button>
            {errOpen && <ul className="ki-err__pop">{last.errors.map((e, i) => <li key={i}>{e.msg}</li>)}</ul>}
          </div>
        )}
      </div>
    </div>
  )
}
