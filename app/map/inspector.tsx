'use client'
import { ArrowUpRight, Building2, Check, EyeOff, Orbit, Pencil, UsersRound, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toneFor, type MapSelection } from '@/lib/map-graph'
import type { MapCircle, MapModel } from '@/lib/map-model'
import type { PersonSummary } from '@/lib/person'
import type { CompanyDetail } from '@/lib/companies'
import type { ProModel } from '@/lib/pro-model'
import { SECTOR_TONES } from '@/lib/pro-graph'
import { SECTORS, SENIORITY, SUBSECTORS } from '@/db/classify'
import SectorSelect from '../companies/sector-select'
import CompanyLogo from '../company-logo'
import { ChannelList } from '../channels'
import { Avatar } from '../avatar'

const TIER_LABEL: Record<string, string> = { proximo: 'próximo', conhecido: 'conhecido', periferia: 'periferia' }
const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '—')

export default function Inspector({ model, pro, selection, onSelect, onClose }: {
  model: MapModel; pro: ProModel; selection: MapSelection; onSelect: (s: MapSelection) => void; onClose: () => void
}) {
  return (
    <aside className="map-inspector" aria-label="Detalhes">
      <button type="button" className="map-inspector-close" onClick={onClose} aria-label="Fechar"><X size={15} /></button>
      {selection.kind === 'person' ? <PersonPanel key={selection.id} id={selection.id} onSelect={onSelect} />
        : selection.kind === 'company' ? <CompanyPanel key={selection.key} companyKey={selection.key} onSelect={onSelect} />
        : selection.kind === 'sector' ? <SectorPanel key={selection.key} pro={pro} sectorKey={selection.key} onSelect={onSelect} />
        : <CirclePanel key={selection.key} model={model} circleKey={selection.key} onSelect={onSelect} onClose={onClose} />}
    </aside>
  )
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="border-b border-line py-2.5">
      <div className="label !text-[11px]">{label}</div>
      <div className="data mt-0.5 !text-[14px] text-ink">{value}</div>
    </div>
  )
}

function PersonPanel({ id, onSelect }: { id: number; onSelect: (s: MapSelection) => void }) {
  const [p, setP] = useState<PersonSummary | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let off = false
    fetch(`/api/people/${id}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => !off && setP(d)).catch(() => !off && setError(true))
    return () => { off = true }
  }, [id])
  if (error) return <div className="label p-6">não deu pra carregar essa pessoa</div>
  if (!p) return <div className="label p-6">carregando…</div>
  const max = Math.max(1, ...p.months.map((m) => m.inn + m.out))
  const circles = p.circles.filter((c) => c.kind !== 'comunidade')
  const communities = p.circles.filter((c) => c.kind === 'comunidade')
  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center gap-4 pr-8">
        <Avatar name={p.name} photoId={p.photoId} size={52} tier={p.tier} />
        <div className="min-w-0">
          <h2 className="truncate text-lead">{p.name ?? '—'}</h2>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <span className="chip !py-0.5" data-tier={p.tier}>{TIER_LABEL[p.tier] ?? p.tier}</span>
            <span className="chip !py-0.5">{p.source}</span>
          </div>
        </div>
      </div>
      {(p.position || p.company) && <p className="text-[15px]">{[p.position, p.company].filter(Boolean).join(' · ')}</p>}

      <div className="grid grid-cols-2 gap-x-6">
        <Stat label="mensagens" value={p.msgTotal} />
        <Stat label="enviadas / recebidas" value={`${p.msgOut} / ${p.msgIn}`} />
        <Stat label="primeira" value={fmt(p.first)} />
        <Stat label="última" value={fmt(p.last)} />
      </div>

      {p.channels.length > 0 && (
        <div>
          <div className="label mb-2">conexões</div>
          <ChannelList channels={p.channels} />
        </div>
      )}

      {p.months.length > 0 && <MonthsChart months={p.months} max={max} />}

      {circles.length > 0 && (
        <div>
          <div className="label mb-2">círculos</div>
          <div className="flex flex-wrap gap-1.5">
            {circles.map((c) => (
              <button key={c.key} type="button" className="chip cursor-pointer hover:bg-stone-200" onClick={() => onSelect({ kind: 'circle', key: c.key })}>
                <span className="size-2 rounded-pill" style={{ background: toneFor(c.key) }} />
                {c.kind === 'empresa' && <Building2 size={11} />}
                {c.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {communities.length > 0 && (
        <div className="label">também em {communities.length} comunidade{communities.length > 1 ? 's' : ''}: {communities.slice(0, 3).map((c) => c.name).join(', ')}{communities.length > 3 ? '…' : ''}</div>
      )}

      {(p.phones.length > 0 || p.emails.length > 0) && (
        <div className="data space-y-1">{[...p.phones, ...p.emails].map((x) => <div key={x}>{x}</div>)}</div>
      )}

      <Link href={`/contacts/${p.id}`} className="btn btn-primary w-full gap-2">abrir perfil completo <ArrowUpRight size={13} /></Link>
    </div>
  )
}

function CirclePanel({ model, circleKey, onSelect, onClose }: { model: MapModel; circleKey: string; onSelect: (s: MapSelection) => void; onClose: () => void }) {
  const router = useRouter()
  const c: MapCircle | undefined = [...model.circles, ...model.communities].find((x) => x.key === circleKey)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(c?.name ?? '')
  const [saving, setSaving] = useState(false)
  if (!c) return <div className="label p-6">círculo fora do mapa. <Link className="underline" href={`/circles/${encodeURIComponent(circleKey)}`}>abrir</Link></div>

  async function save(body: { name?: string | null; hidden?: boolean }) {
    setSaving(true)
    try {
      const r = await fetch(`/api/circles/${encodeURIComponent(circleKey)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      if (!r.ok) throw new Error(await r.text())
      setEditing(false)
      if (body.hidden) onClose()
      router.refresh()
    } catch (e) {
      alert(`não deu pra salvar: ${(e as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  const Icon = c.kind === 'empresa' ? Building2 : c.kind === 'comunidade' ? UsersRound : Orbit
  const members = c.members.map((m) => ({ ...m, p: model.people[m.id] })).filter((m) => m.p)
  return (
    <div className="space-y-6 p-6">
      <div className="pr-8">
        <div className="label mb-2 flex items-center gap-2">
          <span className="size-2.5 rounded-pill" style={{ background: toneFor(c.key) }} />
          <Icon size={12} /> {c.kind === 'grupos' ? 'círculo' : c.kind}
        </div>
        {editing ? (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); save({ name }) }}>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className="field min-w-0 flex-1 !py-1.5" maxLength={120} />
            <button type="submit" disabled={saving} className="btn !px-3" aria-label="Salvar"><Check size={14} /></button>
          </form>
        ) : (
          <h2 className="group flex items-center gap-2 text-lead">
            <span className="min-w-0 truncate">{c.name}</span>
            <button type="button" onClick={() => setEditing(true)} className="shrink-0 rounded-pill p-1.5 text-metal-600 hover:bg-stone-200 hover:text-ink" aria-label="Renomear"><Pencil size={14} /></button>
          </h2>
        )}
        {c.name !== c.autoName && !editing && (
          <button type="button" className="label mt-1 hover:text-ink" onClick={() => save({ name: null })}>nome original: {c.autoName} · restaurar</button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-x-6">
        <Stat label="pessoas" value={c.size} />
        <Stat label="conhecidas" value={c.knownSize} />
        <Stat label="mensagens" value={c.msgTotal} />
        <Stat label="última" value={fmt(c.last)} />
      </div>

      {c.groups.length > 0 && (
        <div>
          <div className="label mb-2">{c.groups.length > 1 ? `${c.groups.length} grupos fundidos` : 'grupo'}</div>
          <ul className="space-y-1">
            {c.groups.map((g, i) => (
              <li key={i} className="flex items-baseline justify-between gap-3 text-[14px]">
                <span className="truncate text-ink">{g.title ?? '—'}</span>
                <span className="data shrink-0 !text-[11px]">{g.members} · {g.msgs} msgs</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {members.length > 0 && (
        <div>
          <div className="label mb-2">quem mais pesa</div>
          <ul className="space-y-0.5">
            {members.slice(0, 16).map(({ id, msgs, p }) => (
              <li key={id}>
                <button type="button" onClick={() => onSelect({ kind: 'person', id })} className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-stone-200">
                  <Avatar name={p.name} photoId={p.photoId} size={24} tier={p.tier} />
                  <span className="min-w-0 flex-1 truncate text-[14px] text-ink">{p.name}</span>
                  <span className="data !text-[11px]">{msgs ? `${msgs} msgs` : TIER_LABEL[p.tier]}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Link href={`/circles/${encodeURIComponent(c.key)}`} className="btn btn-primary gap-2">abrir círculo <ArrowUpRight size={13} /></Link>
        <button type="button" disabled={saving} onClick={() => save({ hidden: true })} className="btn gap-2" title="Some do mapa e das tags. Dá pra voltar em Círculos."><EyeOff size={13} /> esconder</button>
      </div>
    </div>
  )
}

function CompanyPanel({ companyKey, onSelect }: { companyKey: string; onSelect: (s: MapSelection) => void }) {
  const [c, setC] = useState<CompanyDetail | null>(null)
  const [error, setError] = useState(false)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let off = false
    fetch(`/api/companies/${encodeURIComponent(companyKey)}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => !off && setC(d)).catch(() => !off && setError(true))
    return () => { off = true }
  }, [companyKey, reload])
  if (error) return <div className="label p-6">não deu pra carregar essa empresa</div>
  if (!c) return <div className="label p-6">carregando…</div>
  return (
    <div className="space-y-6 p-6">
      <div className="pr-8">
        <div className="label mb-2 flex items-center gap-2">
          <span className="size-2.5 rounded-pill" style={{ background: SECTOR_TONES[c.sector] }} /> empresa
        </div>
        <h2 className="flex items-center gap-3 text-lead"><CompanyLogo name={c.name} logoFile={c.logoFile} domain={c.domain} size={36} />{c.name}</h2>
        <div className="mt-2"><SectorSelect companyKey={c.key} sector={c.sector} subsector={c.subsector} edited={c.edited} onDone={() => setReload((n) => n + 1)} /></div>
      </div>
      <div className="grid grid-cols-3 gap-x-4">
        <Stat label="pessoas" value={c.people} />
        <Stat label="próximos" value={c.close} />
        <Stat label="decisores" value={c.decisionMakers} />
      </div>
      <div>
        <div className="label mb-2">quem está lá</div>
        <ul className="space-y-1">
          {c.members.slice(0, 20).map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onSelect({ kind: 'person', id: p.id })} className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-stone-200">
                <Avatar name={p.name} photoId={p.photoId} size={28} tier={p.tier} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] text-ink">{p.name}</span>
                  <span className="label block truncate !text-[11px]">{[p.position, p.seniority ? SENIORITY[p.seniority as keyof typeof SENIORITY] : null].filter(Boolean).join(' · ')}</span>
                  {p.tier !== 'proximo' && p.introducers[0] && (
                    <span className="label block truncate !text-[11px] text-metal-700">↳ via {p.introducers[0].name} ({p.introducers[0].via})</span>
                  )}
                </span>
                {p.tier === 'proximo' && <span className="chip !px-2 !py-0 !text-[10px]" data-tier="proximo">próx</span>}
              </button>
            </li>
          ))}
        </ul>
        {c.members.length > 20 && <div className="label mt-2">+{c.members.length - 20} pessoas</div>}
      </div>
      <Link href={`/companies/${encodeURIComponent(c.key)}`} className="btn btn-primary w-full gap-2">abrir empresa <ArrowUpRight size={13} /></Link>
    </div>
  )
}

function SectorPanel({ pro, sectorKey, onSelect }: { pro: ProModel; sectorKey: string; onSelect: (s: MapSelection) => void }) {
  const s = pro.sectors.find((x) => x.key === sectorKey)
  if (!s) return <div className="label p-6">setor sem gente</div>
  return (
    <div className="space-y-6 p-6">
      <div className="pr-8">
        <div className="label mb-2 flex items-center gap-2"><span className="size-2.5 rounded-pill" style={{ background: SECTOR_TONES[s.key] }} /> setor</div>
        <h2 className="text-lead">{SECTORS[s.key]}</h2>
      </div>
      <div className="grid grid-cols-3 gap-x-4">
        <Stat label="pessoas" value={s.people} />
        <Stat label="conhecidas" value={s.known} />
        <Stat label="empresas" value={s.totalCompanies} />
      </div>
      <ul className="space-y-0.5">
        {s.companies.map((c) => (
          <li key={c.key}>
            <button type="button" onClick={() => onSelect({ kind: 'company', key: c.key })} className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-stone-200">
              <CompanyLogo name={c.name} logoFile={c.logoFile} domain={c.domain} size={26} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] text-ink">{c.name}</span>
                <span className="label block !text-[11px]">{c.subsector ? `${SUBSECTORS[c.subsector]} · ` : ''}{c.people} pessoas{c.decisionMakers ? ` · ${c.decisionMakers} decisores` : ''}</span>
              </span>
              {c.close > 0 && <span className="chip !px-2 !py-0 !text-[10px]" data-tier="proximo">{c.close} próx</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** Mensagens por mês nos últimos 12 meses: escuro = você mandou, claro = a pessoa mandou. */
function MonthsChart({ months, max }: { months: { m: string; inn: number; out: number }[]; max: number }) {
  const total = months.reduce((a, m) => a + m.inn + m.out, 0)
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <span className="label">mensagens por mês</span>
        <span className="label !text-[11px]">últimos 12 meses · {total.toLocaleString('pt-BR')}</span>
      </div>
      {total === 0 ? <p className="text-[13px] text-metal-600">Sem conversa nos últimos 12 meses.</p> : (
        <>
          <div className="flex h-16 items-end gap-[3px] border-b border-border-strong">
            {months.map((m) => {
              const [y, mo] = m.m.split('-').map(Number)
              return (
                <div key={m.m} className="flex h-full flex-1 flex-col justify-end" title={`${MES[mo - 1]}/${String(y).slice(2)}: você mandou ${m.out}, recebeu ${m.inn}`}>
                  {m.out > 0 && <div className="rounded-t-[2px] bg-metal-700" style={{ height: `${(m.out / max) * 100}%`, minHeight: 2 }} />}
                  {m.inn > 0 && <div className={`bg-border-strong ${m.out ? '' : 'rounded-t-[2px]'}`} style={{ height: `${(m.inn / max) * 100}%`, minHeight: 2 }} />}
                </div>
              )
            })}
          </div>
          <div className="mt-1 flex gap-[3px]">
            {months.map((m) => {
              const mo = Number(m.m.slice(5)) - 1
              return <span key={m.m} className="flex-1 text-center font-mono text-[10px] text-metal-600">{mo === 0 ? `'${m.m.slice(2, 4)}` : MES[mo][0]}</span>
            })}
          </div>
          <div className="mt-2 flex gap-4 font-mono text-[11px] text-metal-600">
            <span className="flex items-center gap-1.5"><i className="inline-block size-2 rounded-[2px] bg-metal-700" />você mandou</span>
            <span className="flex items-center gap-1.5"><i className="inline-block size-2 rounded-[2px] bg-border-strong" />recebeu</span>
          </div>
        </>
      )}
    </div>
  )
}
