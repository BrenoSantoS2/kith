'use client'
import { ArrowUpRight, Check, Undo2, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useLayoutEffect, useRef, useState, useTransition } from 'react'
import './matches.css'
import { GlidePillTabs } from '@/components/microkit/glide-pill-tabs'
import { StatusButton, type Status } from '../status-button'
import { Avatar } from '../avatar'
import { groupMatches, type MatchOption } from '@/lib/match-groups'
import type { MatchRow, MatchSide } from '@/lib/matches'
import type { SourceBadge } from '@/lib/source-badges'

function SourceLogo({ b, size = 18 }: { b: SourceBadge; size?: number }) {
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-[6px] border border-border bg-stone-50" style={{ width: size + 8, height: size + 8 }} title={b.label}>
      {b.logo ? <img src={`/logos/${b.logo}`} alt={b.label} style={{ width: size * 0.75, height: size * 0.75 }} /> : null}
    </span>
  )
}

function Side({ s }: { s: MatchSide }) {
  const agendaName = s.savedName ?? s.pushName
  const detail =
    s.badge.key === 'linkedin' ? [s.position, s.company].filter(Boolean).join(' · ')
    : s.badge.key === 'whatsapp' ? [agendaName ? `${s.savedName ? 'salvo como' : 'perfil'} “${agendaName}”` : null, s.phone, s.circles.slice(0, 2).join(' · ')].filter(Boolean).join(' · ')
    : [s.email, s.phone, [s.position, s.company].filter(Boolean).join(' · ')].filter(Boolean).join(' · ')
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <span className="relative shrink-0">
        <Avatar name={s.name} photoId={s.photoId} tier={s.tier} size={40} />
        <span className="absolute -right-1.5 -bottom-1.5"><SourceLogo b={s.badge} size={14} /></span>
      </span>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate text-[15px] font-medium text-ink">{s.name ?? '—'}</span>
          {s.profileUrl && <a href={s.profileUrl} target="_blank" rel="noreferrer" className="text-metal-600 hover:text-ink" title="Abrir perfil"><ArrowUpRight size={13} /></a>}
        </div>
        <div className="label flex items-center gap-1.5 !text-[12px]">
          <span className="text-ink">via {s.badge.label}</span>
          {s.also.length > 0 && <span className="flex items-center gap-1">· também em {s.also.map((b) => <SourceLogo key={b.key} b={b} size={10} />)}</span>}
          {s.msgTotal > 0 && <span>· {s.msgTotal.toLocaleString('pt-BR')} msgs</span>}
        </div>
        {detail && <div className="label truncate !text-[12px]">{detail}</div>}
      </div>
    </div>
  )
}

type Phase = 'busy' | 'success' | 'closing'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const COLLAPSE_MS = 520

export default function MatchReview({ tab, pending, linked }: { tab: 'revisar' | 'unidos'; pending: MatchRow[]; linked: MatchRow[] }) {
  const router = useRouter()
  const [done, setDone] = useState<Set<string>>(new Set())
  const [phase, setPhase] = useState<Record<string, Phase>>({})
  const [, startTransition] = useTransition()
  const keyOf = (m: MatchRow) => `${m.a.id}|${m.b.id}`
  const setP = (k: string, p: Phase | null) => setPhase((x) => { const n = { ...x }; if (p) n[k] = p; else delete n[k]; return n })

  const post = async (list: { m: MatchRow; decision: 'same' | 'different' }[]) => {
    const r = await fetch('/api/matches', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decisions: list.map(({ m, decision }) => ({ a: m.a.id, b: m.b.id, decision })) }) })
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`)
  }
  /** Sai da lista depois que a linha se recolheu; só então pede os dados novos (senão a linha some de supetão). */
  const finish = (k: string, list: { m: MatchRow }[]) => {
    setDone((d) => { const n = new Set(d); for (const { m } of list) n.add(keyOf(m)); return n })
    setP(k, null)
    startTransition(() => router.refresh())
  }

  /** Confirmar: o botão vira loader, depois check, e a linha se recolhe. */
  async function confirm(k: string, list: { m: MatchRow; decision: 'same' | 'different' }[]) {
    setP(k, 'busy')
    try {
      await Promise.all([post(list), sleep(200)])
      setP(k, 'success')
      await sleep(420)
      setP(k, 'closing')
      await sleep(COLLAPSE_MS)
      finish(k, list)
    } catch (e) {
      setP(k, null)
      alert(`não deu: ${(e as Error).message}`)
    }
  }
  /** Não / separar / nenhuma: só recolhe a linha enquanto grava. */
  async function dismiss(k: string, list: { m: MatchRow; decision: 'same' | 'different' }[]) {
    setP(k, 'closing')
    try {
      await Promise.all([post(list), sleep(COLLAPSE_MS)])
      finish(k, list)
    } catch (e) {
      setP(k, null)
      alert(`não deu: ${(e as Error).message}`)
    }
  }
  const statusOf = (k: string): Status => (phase[k] === 'busy' ? 'processing' : phase[k] === 'success' || phase[k] === 'closing' ? 'success' : 'idle')

  const list = (tab === 'revisar' ? pending : linked).filter((m) => !done.has(keyOf(m)))
  return (
    <div className="space-y-6">
      <div>
        <div className="label mb-2">kith / revisar</div>
        <h1 className="text-title">Mesma pessoa?</h1>
        <p className="mt-1 max-w-3xl">
          Liga a mesma pessoa entre WhatsApp, LinkedIn, Gmail, Agenda e contatos (o logo mostra de onde vem cada lado).
          O Kith só une sozinho quando é inequívoco; o resto fica aqui. Suas respostas valem pra sempre, inclusive em reimportações.
        </p>
      </div>

      <GlidePillTabs ariaLabel="Revisar ou unidos" value={tab} onChange={(t) => router.push(t === 'unidos' ? '/matches?tab=unidos' : '/matches')}
        options={[
          { key: 'revisar', label: <>pra revisar <span className="opacity-60">{pending.length - (tab === 'revisar' ? done.size : 0)}</span></> },
          { key: 'unidos', label: <>unidos <span className="opacity-60">{linked.length}</span></> },
        ]} />

      <div className="panel">
        {list.length === 0 && <div className="label px-6 py-16 text-center">{tab === 'revisar' ? 'nada pra revisar. 👌' : 'nenhuma união ainda'}</div>}
        {(tab === 'revisar' ? groupMatches(list) : list.map((row) => ({ kind: 'pair' as const, row }))).map((g) => {
          if (g.kind === 'branch') {
            const k = `b${g.hub.id}`
            return (
              <div key={k} className="kr-row" data-closing={phase[k] === 'closing' || undefined}>
                <div><Branch hub={g.hub} options={g.options} phase={phase[k]} status={statusOf(k)}
                  onPick={(chosen) => confirm(k, g.options.map((o) => ({ m: o.row, decision: o === chosen ? ('same' as const) : ('different' as const) })))}
                  onNone={() => dismiss(k, g.options.map((o) => ({ m: o.row, decision: 'different' as const })))} /></div>
              </div>
            )
          }
          const m = g.row
          const k = keyOf(m)
          const busy = !!phase[k]
          return (
            <div key={k} className="kr-row" data-closing={phase[k] === 'closing' || undefined}>
              <div>
                <div className="kr-inner flex flex-wrap items-center gap-4 border-b border-line px-6 py-4">
                  <Side s={m.a} />
                  <div className="flex w-44 shrink-0 flex-col items-center text-center">
                    <span className="font-mono text-[12px] text-ink">{Math.round(m.score * 100)}%</span>
                    <span className="label !text-[11px] leading-tight">{m.reason}</span>
                  </div>
                  <Side s={m.b} />
                  {tab === 'revisar' ? (
                    <div className="kr-actions" data-busy={busy || undefined}>
                      <StatusButton status={statusOf(k)} labels={{ idle: 'mesma', processing: 'unindo', success: 'unidas' }} onClick={() => confirm(k, [{ m, decision: 'same' }])} />
                      <span className="kr-no"><button type="button" disabled={busy} onClick={() => dismiss(k, [{ m, decision: 'different' }])} className="btn gap-1.5"><X size={13} /> não</button></span>
                    </div>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => dismiss(k, [{ m, decision: 'different' }])} className="btn shrink-0 gap-1.5" title="Separa e lembra que não são a mesma pessoa"><Undo2 size={13} /> separar</button>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Um contato, várias opções: ramos saindo dele (como no mapa) e você escolhe uma. */
function Branch({ hub, options, phase, status, onPick, onNone }: {
  hub: MatchSide; options: MatchOption[]; phase?: Phase; status: Status; onPick: (o: MatchOption) => void; onNone: () => void
}) {
  const [chosen, setChosen] = useState<number | null>(null)
  const busy = !!phase
  // deu erro e voltou: solta a escolha
  if (!phase && chosen != null && status === 'idle') queueMicrotask(() => setChosen(null))
  const host = useRef<HTMLDivElement>(null)
  const hubRef = useRef<HTMLDivElement>(null)
  const optRefs = useRef<(HTMLDivElement | null)[]>([])
  const [geo, setGeo] = useState<{ paths: string[]; x0: number; x1: number } | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const gid = `br${hub.id}`

  useLayoutEffect(() => {
    const el = host.current
    if (!el) return
    const draw = () => {
      const base = el.getBoundingClientRect()
      const hb = hubRef.current?.getBoundingClientRect()
      const rs = optRefs.current.map((o) => o?.getBoundingClientRect()).filter((r): r is DOMRect => !!r)
      if (!hb || !rs.length) return
      // sai do fim do nome, tronco até o ponto de divisão (no meio das opções), e ramos espelhados
      const ax = hb.right - base.left + 14
      const ay = hb.top + hb.height / 2 - base.top
      const ends = rs.map((r) => ({ x: r.left - base.left - 4, y: r.top + r.height / 2 - base.top }))
      const fy = ends.reduce((s, e) => s + e.y, 0) / ends.length
      const bxMin = Math.min(...ends.map((e) => e.x))
      const gx = ax + (bxMin - ax) * 0.55
      const tm = (ax + gx) / 2
      const trunk = `M ${ax},${ay} C ${tm},${ay} ${tm},${fy} ${gx},${fy}`
      setGeo({
        x0: ax, x1: gx,
        paths: ends.map((e) => { const m = (gx + e.x) / 2; return `${trunk} C ${m},${fy} ${m},${e.y} ${e.x},${e.y}` }),
      })
    }
    draw()
    const ro = new ResizeObserver(draw)
    ro.observe(el)
    return () => ro.disconnect()
  }, [options.length])

  const top = chosen ?? hover
  const order = geo ? geo.paths.map((_, i) => i).sort((a, b) => (a === top ? 1 : b === top ? -1 : 0)) : []
  return (
    <div ref={host} className="kr-inner relative border-b border-line px-6 py-5">
      {geo && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
          <defs>
            {[['n', 'var(--color-border-strong)'], ['h', 'var(--color-signal)']].map(([k, c]) => (
              <linearGradient key={k} id={`${gid}${k}`} gradientUnits="userSpaceOnUse" x1={geo.x0} y1="0" x2={geo.x1} y2="0">
                <stop offset="0" stopColor={c} stopOpacity="0" />
                <stop offset="1" stopColor={c} stopOpacity="1" />
              </linearGradient>
            ))}
          </defs>
          {order.map((i) => (
            <path key={i} d={geo.paths[i]} fill="none" strokeLinecap="round"
              stroke={`url(#${gid}${(chosen ?? hover) === i ? 'h' : 'n'})`} strokeWidth={(chosen ?? hover) === i ? 2.2 : 1.5}
              strokeOpacity={chosen != null ? (chosen === i ? 1 : 0) : hover != null && hover !== i ? 0.4 : 1} style={{ transition: 'stroke-width 150ms, stroke-opacity 260ms' }} />
          ))}
        </svg>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_96px_minmax(0,1.6fr)] items-center max-md:grid-cols-1 max-md:gap-4">
        <div className="min-w-0">
          <div className="label mb-2 !text-[11px]">qual dessas é a mesma pessoa?</div>
          <div ref={hubRef} className="inline-flex max-w-full"><Side s={hub} /></div>
          <div className="mt-3">
            <button type="button" disabled={busy} onClick={onNone} className="kr-fade btn gap-1.5" data-out={(busy && chosen != null) || undefined}><X size={13} /> nenhuma</button>
          </div>
        </div>
        <div className="max-md:hidden" />
        <div className="flex min-w-0 flex-col gap-2">
          {options.map((o, i) => (
            <div key={o.side.id} ref={(el) => { optRefs.current[i] = el }}
              onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}
              data-out={(busy && chosen != null && chosen !== i) || undefined}
              className={`kr-fade flex flex-wrap items-center gap-3 rounded-[var(--radius-md)] border bg-stone-50 px-4 py-3 transition-colors ${hover === i || chosen === i ? 'border-signal' : 'border-line'}`}>
              <Side s={o.side} />
              <div className="flex w-28 shrink-0 flex-col items-center text-center">
                <span className="font-mono text-[12px] text-ink">{Math.round(o.score * 100)}%</span>
                <span className="label !text-[11px] leading-tight">{o.reason.replace(' · há outros candidatos', '')}</span>
              </div>
              <StatusButton className="shrink-0" status={chosen === i ? status : 'idle'} disabled={busy} labels={{ idle: 'é essa', processing: 'unindo', success: 'unidas' }}
                onClick={() => { setChosen(i); onPick(o) }} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
