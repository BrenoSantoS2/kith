'use client'
// UI gerada pela IA: no meio da resposta ela escreve um bloco ```kith {"type": "...", "id": 123}``` e o chat desenha o
// cartão. A IA só escolhe o tipo e a pessoa; os números vêm do banco local (/api/chat/ui), nunca do texto da IA.
import Link from 'next/link'
import { useEffect, useState } from 'react'
import type { Dynamics } from '@/lib/chat/dynamics'
import { initials } from '@/lib/initials'
import './gen-ui.css'

const TYPES = ['pessoa', 'relacao', 'rota'] as const
export type UiSpec = { type: (typeof TYPES)[number]; id: number }
export type Segment = { kind: 'md'; text: string } | { kind: 'ui'; spec: UiSpec | null; done: boolean }

function parseSpec(raw: string): UiSpec | null {
  try {
    const o = JSON.parse(raw) as Record<string, unknown>
    const type = (o.type ?? o.tipo) as UiSpec['type']
    const id = Number(o.id ?? o.pessoa ?? o.person)
    return TYPES.includes(type) && Number.isInteger(id) && id > 0 ? { type, id } : null
  } catch {
    return null
  }
}

/** Separa o texto em markdown e blocos ```kith. O último bloco pode estar chegando (sem o fecho): vira esqueleto. */
export function splitUi(text: string): Segment[] {
  const out: Segment[] = []
  const re = /```kith[^\n]*\n?([\s\S]*?)(```|$)/g
  let at = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > at) out.push({ kind: 'md', text: text.slice(at, m.index) })
    const done = m[2] === '```'
    out.push({ kind: 'ui', spec: done ? parseSpec(m[1].trim()) : null, done })
    at = m.index + m[0].length
    if (!done) break
  }
  // o começo de uma cerca ainda chegando ("``", "```ki") não aparece como texto solto
  const rest = text.slice(at).replace(/\n?`{1,3}[a-z]{0,4}$/, '')
  if (rest.trim()) out.push({ kind: 'md', text: rest })
  return out
}

// ── dados ────────────────────────────────────────────────────────────────────

type Head = { id: number; name: string; tier: string; company: string | null; position: string | null; messages: number; last: string | null; groups: number; photo: boolean }
type PessoaData = { person: Head; channels: string[] }
type RelacaoData = { person: Head; dynamics: NonNullable<Dynamics> | null }
type RotaData = { person: Head; direct: boolean; advice: string; introducers: (Head & { how: string })[] }

const cache = new Map<string, Promise<unknown>>()
function useUiData<T>(spec: UiSpec): { data: T | null; error: string | null } {
  const key = `${spec.type}:${spec.id}`
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null }>({ key, data: null, error: null })
  useEffect(() => {
    let alive = true
    if (!cache.has(key)) {
      cache.set(key, fetch(`/api/chat/ui?kind=${spec.type}&id=${spec.id}`).then(async (r) => {
        const body = await r.json()
        if (!r.ok) throw new Error(body.error ?? 'não deu pra carregar')
        return body
      }))
    }
    cache.get(key)!.then((data) => { if (alive) setState({ key, data: data as T, error: null }) }, (e: Error) => { cache.delete(key); if (alive) setState({ key, data: null, error: e.message }) })
    return () => { alive = false }
  }, [key, spec.type, spec.id])
  return state.key === key ? state : { data: null, error: null }
}

// ── peças ────────────────────────────────────────────────────────────────────

const int = (n: number) => n.toLocaleString('pt-BR')
const first = (name: string) => name.split(/\s+/)[0]
const TIER: Record<string, string> = { proximo: 'próximo', conhecido: 'conhecido', periferia: 'periferia' }
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`
function ago(iso: string | null) {
  if (!iso) return null
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)
  return d <= 0 ? 'hoje' : d === 1 ? 'ontem' : d < 60 ? `há ${d} dias` : d < 730 ? `há ${Math.round(d / 30)} meses` : `há ${Math.round(d / 365)} anos`
}
/** Ritmo dos últimos 30 dias: por dia quando passa de 1, senão por semana (a maioria das relações). */
const pace = (perDay: number) => perDay >= 1 ? `${int(Math.round(perDay))} por dia` : perDay * 7 >= 0.5 ? `${int(Math.round(perDay * 7))} por semana` : 'sem mensagens em 30 dias'
const minutes = (m: number | null) => (m == null ? '—' : m < 1 ? 'menos de 1 min' : m < 90 ? `${Math.round(m)} min` : `${Math.round(m / 60)} h`)

// a página pode já ter a foto em cache antes do onLoad existir: confere no ref também
function showLoaded(img: HTMLImageElement | null) {
  if (img?.complete && img.naturalWidth) img.dataset.loaded = ''
}
function Avatar({ p, size = 40 }: { p: Pick<Head, 'id' | 'name' | 'photo' | 'tier'>; size?: number }) {
  return (
    <span className="map-avatar kg-av" data-tier={p.tier} style={{ width: size, height: size, fontSize: size * 0.34 }} aria-hidden>
      {initials(p.name)}
      {p.photo && <img src={`/api/people/${p.id}/photo`} alt="" ref={showLoaded} onLoad={(e) => showLoaded(e.currentTarget)} />}
    </span>
  )
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string | null }) {
  return (
    <div className="kg-tile">
      <span className="kg-tile__label">{label}</span>
      <span className="kg-tile__value">{value}</span>
      {sub && <span className="kg-tile__sub">{sub}</span>}
    </div>
  )
}

/** Mês a mês, empilhado (você embaixo, a pessoa em cima), com legenda e o valor do mês no hover. */
function MonthChart({ rows, name }: { rows: { m: string; you: number; them: number }[]; name: string }) {
  const firstActive = rows.findIndex((r) => r.you + r.them > 0)
  const shown = rows.slice(Math.max(0, Math.min(firstActive, rows.length - 6)))
  const max = Math.max(1, ...shown.map((r) => r.you + r.them))
  const [hover, setHover] = useState<number | null>(null)
  const h = hover != null ? shown[hover] : null
  return (
    <div className="kg-chart">
      <div className="kg-chart__head">
        <span className="kg-chart__title">Mês a mês</span>
        <span className="kg-legend"><i data-s="you" />você<i data-s="them" />{name}</span>
      </div>
      <div className="kg-chart__tip" aria-live="polite">{h ? `${monthLabel(h.m)} · você ${int(h.you)} · ${name} ${int(h.them)}` : ' '}</div>
      <div className="kg-bars" onMouseLeave={() => setHover(null)}>
        {shown.map((r, i) => (
          <div key={r.m} className="kg-bars__col" data-hover={hover === i || undefined} onMouseEnter={() => setHover(i)} tabIndex={0} onFocus={() => setHover(i)}
            aria-label={`${monthLabel(r.m)}: você ${r.you}, ${name} ${r.them}`}>
            <div className="kg-bars__stack" style={{ height: `${((r.you + r.them) / max) * 100}%` }}>
              {r.them > 0 && <span data-s="them" style={{ flexGrow: r.them }} />}
              {r.you > 0 && <span data-s="you" style={{ flexGrow: r.you }} />}
            </div>
            <span className="kg-bars__x">{i % 2 === (shown.length - 1) % 2 ? monthLabel(r.m) : ''}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** As 24 horas do dia, uma série só: onde a conversa acontece. */
function HourStrip({ byHour, peak }: { byHour: number[]; peak: number[] }) {
  const max = Math.max(1, ...byHour)
  const peakLabel = peak.map((h) => `${h}h`).join(', ')
  return (
    <div className="kg-hours">
      <div className="kg-chart__head"><span className="kg-chart__title">Quando vocês falam</span><span className="kg-hours__peak">pico às {peakLabel}</span></div>
      <div className="kg-hours__bars">
        {byHour.map((n, h) => <span key={h} title={`${h}h: ${int(n)} mensagens`} data-peak={peak.includes(h) || undefined} style={{ height: `${Math.max(3, (n / max) * 100)}%` }} />)}
      </div>
      <div className="kg-hours__axis"><span>0h</span><span>6h</span><span>12h</span><span>18h</span><span>23h</span></div>
    </div>
  )
}

// ── cartões ──────────────────────────────────────────────────────────────────

function PessoaCard({ spec }: { spec: UiSpec }) {
  const { data, error } = useUiData<PessoaData>(spec)
  if (error) return <Failed text={error} />
  if (!data) return <Skeleton />
  const p = data.person
  const facts = [p.messages ? `${int(p.messages)} mensagens` : null, p.last ? `última ${ago(p.last)}` : null, p.groups ? `${int(p.groups)} grupos em comum` : null].filter(Boolean)
  return (
    <Link href={`/contacts/${p.id}`} className="kg kg--link kg-person">
      <Avatar p={p} size={46} />
      <span className="kg-person__body">
        <span className="kg-person__top"><b>{p.name}</b><span className="kg-chip" data-tier={p.tier}>{TIER[p.tier] ?? p.tier}</span></span>
        {(p.position || p.company) && <span className="kg-person__job">{[p.position, p.company].filter(Boolean).join(' · ')}</span>}
        {facts.length > 0 && <span className="kg-person__facts">{facts.join(' · ')}</span>}
        {data.channels.length > 0 && <span className="kg-person__facts">{data.channels.join(' · ')}</span>}
      </span>
    </Link>
  )
}

function RelacaoCard({ spec }: { spec: UiSpec }) {
  const { data, error } = useUiData<RelacaoData>(spec)
  if (error) return <Failed text={error} />
  if (!data) return <Skeleton tall />
  const p = data.person
  const d = data.dynamics
  const name = first(p.name)
  if (!d) return <Failed text={`Sem conversa privada com ${name} importada.`} />
  const cmp = d.compared_to_others
  const ini = d.initiative
  const theirShare = ini.you_start_share == null ? null : 100 - ini.you_start_share
  const since = new Date(`${d.history.first}T12:00:00Z`)
  return (
    <div className="kg kg-rel">
      <div className="kg-rel__head">
        <Avatar p={p} size={40} />
        <span>
          <b>Você e {name}</b>
          <span className="kg-rel__sub">conversa privada desde {MONTHS[since.getUTCMonth()]}/{String(since.getUTCFullYear()).slice(2)} · {int(d.history.messages)} mensagens</span>
        </span>
      </div>
      <div className="kg-tiles">
        <Tile label="Quem puxa assunto" value={theirShare == null ? '—' : `${name} ${theirShare}% · você ${ini.you_start_share}%`}
          sub={cmp?.you_start_share_median != null ? `nas suas outras conversas, você puxa ${cmp.you_start_share_median}%` : `${int(ini.conversations)} conversas`} />
        <Tile label="Primeira resposta" value={`você ${minutes(d.replies.your_first_reply_median_min)} · ${name} ${minutes(d.replies.their_first_reply_median_min)}`}
          sub={d.compared_to_others?.your_first_reply_median_min != null ? `quando o outro puxa assunto · com o resto da rede você leva ${minutes(d.compared_to_others.your_first_reply_median_min)}` : 'quando o outro puxa assunto (mediana)'} />
        <Tile label="Ritmo agora" value={pace(d.trend.per_day_last_30 ?? 0)}
          sub={d.trend.change_vs_prev_pct == null ? null : `${d.trend.change_vs_prev_pct > 0 ? '+' : ''}${d.trend.change_vs_prev_pct}% contra os 3 meses antes`} />
        <Tile label="Lugar na sua rede" value={cmp ? `nº ${cmp.volume_rank_last_90d} de ${cmp.relationships_compared + 1}` : '—'}
          sub={cmp ? `${int(cmp.volume_last_90d)} mensagens em 90 dias · mediana das outras: ${int(cmp.median_volume_last_90d ?? 0)}` : null} />
      </div>
      <MonthChart rows={d.months.by_month} name={name} />
      <HourStrip byHour={d.timing.by_hour} peak={d.timing.peak_hours} />
    </div>
  )
}

function RotaCard({ spec }: { spec: UiSpec }) {
  const { data, error } = useUiData<RotaData>(spec)
  if (error) return <Failed text={error} />
  if (!data) return <Skeleton />
  const p = data.person
  return (
    <div className="kg kg-route">
      <div className="kg-rel__head">
        <Avatar p={p} size={40} />
        <span><b>Como chegar em {first(p.name)}</b><span className="kg-rel__sub">{data.advice}</span></span>
      </div>
      {data.direct ? null : data.introducers.length ? (
        <ol className="kg-route__list">
          {data.introducers.map((i) => (
            <li key={i.id}>
              <Link href={`/contacts/${i.id}`} className="kg-route__row">
                <span className="kg-route__you">você</span>
                <span className="kg-route__arrow" aria-hidden>→</span>
                <Avatar p={i} size={28} />
                <span className="kg-route__who"><b>{i.name}</b><span>{i.how}</span></span>
                <span className="kg-route__arrow" aria-hidden>→</span>
                <span className="kg-route__target">{first(p.name)}</span>
              </Link>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  )
}

const Skeleton = ({ tall }: { tall?: boolean }) => <div className="kg kg--loading" data-tall={tall || undefined} aria-label="Carregando" />
const Failed = ({ text }: { text: string }) => <div className="kg kg--failed">{text}</div>

/** Um bloco ```kith da resposta: cartão pronto, esqueleto enquanto chega, ou nada se o bloco veio errado. */
export function UiBlock({ spec, done }: { spec: UiSpec | null; done: boolean }) {
  if (!done) return <Skeleton />
  if (!spec) return null
  if (spec.type === 'pessoa') return <PessoaCard spec={spec} />
  if (spec.type === 'relacao') return <RelacaoCard spec={spec} />
  return <RotaCard spec={spec} />
}
