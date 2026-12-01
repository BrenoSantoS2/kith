'use client'
// Lista do mapa: a mesma estrutura do canvas (setor -> empresa -> pessoas, ou círculo -> pessoas),
// com os mesmos filtros da toolbar e o mesmo inspector. Busca também em TODAS as pessoas.
import { ChevronDown, ChevronRight, Download, Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { SECTORS, SENIORITY, SUBSECTORS } from '@/db/classify'
import type { CompanyDetail } from '@/lib/companies'
import { toneFor, type MapOptions, type MapSelection } from '@/lib/map-graph'
import type { MapModel, MapPerson } from '@/lib/map-model'
import { SECTOR_TONES } from '@/lib/pro-graph'
import type { ProCompany, ProModel } from '@/lib/pro-model'
import type { ContactRow } from '@/lib/queries'
import { Avatar } from '../avatar'
import CompanyLogo from '../company-logo'

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const TIER: Record<string, string> = { proximo: 'próximo', conhecido: 'conhecido', periferia: 'periferia' }
const LENS_TIER = { proximo: 'proximo', conhecido: 'pessoas', todos: 'todos' } as const
const PAGE = 12

type Props = { model: MapModel; pro: ProModel; options: MapOptions; selection: MapSelection | null; onSelect: (s: MapSelection) => void }

export default function ListView({ model, pro, options, selection, onSelect }: Props) {
  const [q, setQ] = useState('')
  const f = fold(q.trim())
  const people = usePeopleSearch(q, options.lens)
  const exportHref = `/api/contacts/export?${new URLSearchParams({ tier: LENS_TIER[options.lens], ...(q.trim() ? { q: q.trim() } : {}) })}`

  return (
    <div className="map-list" data-inspector={selection ? '' : undefined}>
      <div className="mx-auto max-w-5xl space-y-6 px-6 pt-32 pb-24">
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search size={15} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-metal-600" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrar empresas, círculos e pessoas (busca em toda a rede)" className="field w-full !pl-10" />
            {q && <button type="button" onClick={() => setQ('')} className="absolute top-1/2 right-4 -translate-y-1/2 text-metal-600 hover:text-ink" aria-label="Limpar"><X size={14} /></button>}
          </div>
          <a href={exportHref} className="btn gap-2" title="Exporta as pessoas da lente atual (e da busca) em CSV"><Download size={13} /> csv</a>
        </div>

        {f.length >= 2 && (
          <Group title="Pessoas" caption={people.loading ? 'buscando…' : `${people.total} na rede toda`} tone="#5B6168" defaultOpen>
            {people.rows.length === 0 && !people.loading && <Empty>ninguém com “{q.trim()}”</Empty>}
            {people.rows.map((r) => (
              <PersonRow key={r.id} id={r.id} name={r.display_name ?? '—'} photoId={r.photo_id} tier={r.tier}
                detail={[r.position, r.company].filter(Boolean).join(' · ') || (r.msg_total ? `${r.msg_total} msgs` : '')}
                selected={selection?.kind === 'person' && selection.id === r.id} onSelect={onSelect} />
            ))}
          </Group>
        )}

        {options.mode === 'pro'
          ? <ProList pro={pro} options={options} f={f} selection={selection} onSelect={onSelect} />
          : <SocialList model={model} options={options} f={f} selection={selection} onSelect={onSelect} />}
      </div>
    </div>
  )
}

function usePeopleSearch(q: string, lens: MapOptions['lens']) {
  const [state, setState] = useState<{ rows: ContactRow[]; total: number; loading: boolean }>({ rows: [], total: 0, loading: false })
  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) { setState({ rows: [], total: 0, loading: false }); return }
    let off = false
    setState((s) => ({ ...s, loading: true }))
    const t = setTimeout(() => {
      fetch(`/api/contacts?${new URLSearchParams({ q: term, tier: LENS_TIER[lens], limit: '30' })}`)
        .then((r) => r.json())
        .then((d) => !off && setState({ rows: d.rows ?? [], total: d.total ?? 0, loading: false }))
        .catch(() => !off && setState({ rows: [], total: 0, loading: false }))
    }, 150)
    return () => { off = true; clearTimeout(t) }
  }, [q, lens])
  return state
}

// ── Profissional: setor -> empresa -> pessoas ─────────────────────────────────

function companyVisible(c: ProCompany, lens: MapOptions['lens']) {
  return lens === 'todos' ? true : lens === 'conhecido' ? c.known > 0 : c.close > 0
}

function ProList({ pro, options, f, selection, onSelect }: { pro: ProModel; options: MapOptions; f: string; selection: MapSelection | null; onSelect: (s: MapSelection) => void }) {
  const dms = pro.decisionMakers.filter((p) => (options.lens !== 'proximo' || p.tier === 'proximo') && (!f || fold(`${p.name} ${p.company ?? ''} ${p.position ?? ''}`).includes(f)))
  const sectors = pro.sectors
    .filter((s) => options.showCompanies || s.key !== 'outros')
    .map((s) => ({ s, list: s.companies.filter((c) => companyVisible(c, options.lens) && (!f || fold(c.name).includes(f) || fold(s.label).includes(f))) }))
    .filter((x) => x.list.length > 0)
  if (!dms.length && !sectors.length) return <Empty>nada com esses filtros</Empty>
  return (
    <>
      {options.showDirect && dms.length > 0 && (
        <Group title="Decisores que você conhece" caption={`diretoria pra cima · ${pro.totals.decisionMakers} na rede`} tone="#5B6168" defaultOpen>
          {dms.map((p) => (
            <PersonRow key={p.id} id={p.id} name={p.name} photoId={p.photoId} tier={p.tier}
              detail={[p.position, p.company].filter(Boolean).join(' · ')} selected={selection?.kind === 'person' && selection.id === p.id} onSelect={onSelect} />
          ))}
        </Group>
      )}
      {sectors.map(({ s, list }, i) => (
        <Group key={s.key} title={SECTORS[s.key]} caption={`${s.known} conhecidos · ${list.length} empresas`} tone={SECTOR_TONES[s.key]} defaultOpen={i < 3 || !!f}
          onTitle={() => onSelect({ kind: 'sector', key: s.key })}>
          <Paged items={list} render={(c) => <CompanyRow key={c.key} c={c} selection={selection} onSelect={onSelect} />} />
        </Group>
      ))}
    </>
  )
}

function CompanyRow({ c, selection, onSelect }: { c: ProCompany; selection: MapSelection | null; onSelect: (s: MapSelection) => void }) {
  const [open, setOpen] = useState(false)
  const [detail, setDetail] = useState<CompanyDetail | null>(null)
  useEffect(() => {
    if (!open || detail) return
    let off = false
    fetch(`/api/companies/${encodeURIComponent(c.key)}`).then((r) => r.json()).then((d) => !off && setDetail(d)).catch(() => {})
    return () => { off = true }
  }, [open, detail, c.key])
  const selected = selection?.kind === 'company' && selection.key === c.key
  return (
    <div className="border-b border-line last:border-0">
      <button type="button" onClick={() => { setOpen(!open); onSelect({ kind: 'company', key: c.key }) }}
        className={`flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-stone-100 ${selected ? 'bg-stone-100' : ''}`}>
        {open ? <ChevronDown size={14} className="shrink-0 text-metal-600" /> : <ChevronRight size={14} className="shrink-0 text-metal-600" />}
        <CompanyLogo name={c.name} logoFile={c.logoFile} domain={c.domain} size={32} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium text-ink">{c.name}</span>
          <span className="label block truncate !text-[12px]">
            {c.subsector ? `${SUBSECTORS[c.subsector]} · ` : ''}{c.people} pessoa{c.people > 1 ? 's' : ''}{c.decisionMakers ? ` · ${c.decisionMakers} decisor${c.decisionMakers > 1 ? 'es' : ''}` : ''}
          </span>
        </span>
        <span className="flex shrink-0">
          {c.top.map((p, i) => (
            <span key={p.id} className="relative flex rounded-pill ring-2 ring-stone-50" style={{ marginLeft: i ? -7 : 0, zIndex: 5 - i }}><Avatar name={p.name} photoId={p.photoId} tier={p.tier} size={26} /></span>
          ))}
        </span>
        {c.close > 0 ? <span className="chip w-16 shrink-0 justify-center !px-2 !py-0 !text-[11px]" data-tier="proximo">{c.close} próx</span> : <span className="w-16 shrink-0" />}
      </button>
      {open && (
        <div className="bg-stone-100/60 py-1 pl-14">
          {!detail && <div className="label px-4 py-3">carregando…</div>}
          {detail?.members.map((p) => (
            <PersonRow key={p.id} id={p.id} name={p.name ?? '—'} photoId={p.photoId} tier={p.tier} compact
              detail={[p.position, p.seniority ? SENIORITY[p.seniority as keyof typeof SENIORITY] : null].filter(Boolean).join(' · ')}
              via={p.tier !== 'proximo' && p.introducers[0] ? `via ${p.introducers[0].name} (${p.introducers[0].via})` : undefined}
              selected={selection?.kind === 'person' && selection.id === p.id} onSelect={onSelect} />
          ))}
        </div>
      )}
    </div>
  )
}

// ── Social: círculo -> pessoas ────────────────────────────────────────────────

function SocialList({ model, options, f, selection, onSelect }: { model: MapModel; options: MapOptions; f: string; selection: MapSelection | null; onSelect: (s: MapSelection) => void }) {
  const allowed = useMemo(() => new Set(options.lens === 'proximo' ? ['proximo'] : options.lens === 'conhecido' ? ['proximo', 'conhecido'] : ['proximo', 'conhecido', 'periferia']), [options.lens])
  const pick = (ids: number[]) => ids.map((id) => model.people[id]).filter((p): p is MapPerson => !!p && allowed.has(p.tier) && (!f || fold(p.name).includes(f)))
  const circles = model.circles
    .filter((c) => c.kind === 'grupos' || (c.kind === 'empresa' && options.showCompanies))
    .map((c) => ({ c, people: pick(c.members.map((m) => m.id)), nameHit: !!f && fold(c.name).includes(f) }))
    .filter((x) => x.people.length > 0 || x.nameHit)
  const cooling = options.showCooling ? pick(model.cooling) : []
  const direct = options.showDirect ? pick(model.direct) : []
  const communities = options.showCommunities ? model.communities.filter((c) => !f || fold(c.name).includes(f)) : []
  const row = (p: MapPerson, extra?: string) => (
    <PersonRow key={p.id} id={p.id} name={p.name} photoId={p.photoId} tier={p.tier}
      detail={extra ?? ([p.company, p.msgTotal ? `${p.msgTotal} msgs` : null, p.circles.length > 1 ? `${p.circles.length} círculos` : null].filter(Boolean).join(' · '))}
      selected={selection?.kind === 'person' && selection.id === p.id} onSelect={onSelect} />
  )
  if (!circles.length && !cooling.length && !direct.length && !communities.length) return <Empty>nada com esses filtros</Empty>
  return (
    <>
      {cooling.length > 0 && (
        <Group title="Esfriando" caption={`sem falar há ${model.coolingDays}+ dias`} tone="#5B6168" defaultOpen>
          {cooling.map((p) => row(p, p.last ? `última conversa ${new Date(p.last).toLocaleDateString('pt-BR')}` : undefined))}
        </Group>
      )}
      {circles.map(({ c, people }, i) => (
        <Group key={c.key} title={c.name} caption={`${c.knownSize} conhecidos${c.groups.length > 1 ? ` · ${c.groups.length} grupos` : ''}`} tone={toneFor(c.key)}
          defaultOpen={i < 4 || !!f} onTitle={() => onSelect({ kind: 'circle', key: c.key })}>
          <Paged items={people} render={(p) => row(p)} />
        </Group>
      ))}
      {direct.length > 0 && (
        <Group title="Conversas diretas" caption="próximos sem círculo em comum" tone="#5B6168">
          <Paged items={direct} render={(p) => row(p)} />
        </Group>
      )}
      {communities.length > 0 && (
        <Group title="Comunidades" caption={`${model.totals.communities} grupos grandes`} tone="#5B6168">
          {communities.map((c) => (
            <button key={c.key} type="button" onClick={() => onSelect({ kind: 'circle', key: c.key })} className="flex w-full items-center justify-between gap-3 border-b border-line px-5 py-3 text-left last:border-0 hover:bg-stone-100">
              <span className="truncate text-[15px] text-ink">{c.name}</span>
              <span className="label shrink-0 !text-[12px]">{c.size} membros · {c.knownSize} conhecidos</span>
            </button>
          ))}
        </Group>
      )}
    </>
  )
}

// ── peças ─────────────────────────────────────────────────────────────────────

function Group({ title, caption, tone, defaultOpen = false, onTitle, children }: {
  title: string; caption?: string; tone: string; defaultOpen?: boolean; onTitle?: () => void; children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  useEffect(() => { if (defaultOpen) setOpen(true) }, [defaultOpen])
  return (
    <section className="panel">
      <div className="flex items-center gap-2 border-b border-border bg-stone-200 px-5 py-3">
        <button type="button" onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={open}>
          {open ? <ChevronDown size={14} className="text-metal-600" /> : <ChevronRight size={14} className="text-metal-600" />}
          <span className="size-2.5 shrink-0 rounded-pill" style={{ background: tone }} />
          <span className="truncate font-mono text-[12px] tracking-wide text-ink uppercase">{title}</span>
          {caption && <span className="label truncate !text-[11px]">{caption}</span>}
        </button>
        {onTitle && <button type="button" onClick={onTitle} className="label shrink-0 !text-[11px] hover:text-ink">detalhes</button>}
      </div>
      {open && <div>{children}</div>}
    </section>
  )
}

function Paged<T>({ items, render }: { items: T[]; render: (item: T) => React.ReactNode }) {
  const [n, setN] = useState(PAGE)
  return (
    <>
      {items.slice(0, n).map(render)}
      {items.length > n && (
        <button type="button" onClick={() => setN(n + PAGE * 4)} className="label w-full px-5 py-3 text-left hover:bg-stone-100 hover:text-ink">
          mostrar mais {Math.min(PAGE * 4, items.length - n)} de {items.length - n}
        </button>
      )}
    </>
  )
}

function PersonRow({ id, name, photoId, tier, detail, via, selected, compact, onSelect }: {
  id: number; name: string; photoId: number | null; tier: string; detail?: string; via?: string; selected?: boolean; compact?: boolean; onSelect: (s: MapSelection) => void
}) {
  return (
    <button type="button" onClick={() => onSelect({ kind: 'person', id })}
      className={`flex w-full items-center gap-3 border-b border-line px-5 text-left last:border-0 hover:bg-stone-100 ${compact ? 'py-2' : 'py-2.5'} ${selected ? 'bg-stone-100' : ''}`}>
      <Avatar name={name} photoId={photoId} tier={tier} size={compact ? 26 : 30} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium text-ink">{name}</span>
        {(detail || via) && <span className="label block truncate !text-[12px]">{detail}{detail && via ? ' · ' : ''}{via && <span className="text-metal-700">{via}</span>}</span>}
      </span>
      <span className="chip shrink-0 !px-2 !py-0 !text-[11px]" data-tier={tier}>{TIER[tier] ?? tier}</span>
    </button>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="label px-5 py-10 text-center">{children}</div>
}
