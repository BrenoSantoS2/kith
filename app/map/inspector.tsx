'use client'
// Painel à direita do mapa. Tudo vem das fichas de Minha rede: nada é buscado nos importados.
import { ArrowUpRight, Building2, ExternalLink, Orbit, X } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { messageOf, type TagKind } from '../network/api'
import { toneFor, type MapSelection } from '@/lib/map-graph'
import type { MapCircle, MapModel } from '@/lib/map-model'
import type { Person } from '@/lib/manual-network'
import { circleKey, companyKey, companyMembers, isSoloKey, sectorKey, SOLO_NAME, tierOf } from '@/lib/manual-map'
import type { ProModel } from '@/lib/pro-model'
import { SECTOR_TONES } from '@/lib/pro-graph'
import { Avatar } from '../avatar'

const TIER_LABEL: Record<string, string> = { proximo: 'próximo', conhecido: 'conhecido', periferia: 'distante' }
const fmtDay = (d: string | null | undefined) => {
  if (!d) return '—'
  const [y, m, day] = d.slice(0, 10).split('-')
  return y && m && day ? `${day}/${m}/${y}` : d
}

export default function Inspector({ model, pro, people, selection, onSelect, onClose, onRemoveTag }: {
  model: MapModel; pro: ProModel; people: Person[]; selection: MapSelection; onSelect: (s: MapSelection) => void; onClose: () => void
  onRemoveTag: (kind: TagKind, name: string) => Promise<void>
}) {
  return (
    <aside className="map-inspector" aria-label="Detalhes">
      <button type="button" className="map-inspector-close" onClick={onClose} aria-label="Fechar"><X size={15} /></button>
      {selection.kind === 'person' ? <PersonPanel key={selection.id} person={people.find((p) => p.id === selection.id)} onSelect={onSelect} />
        : selection.kind === 'company' ? <CompanyPanel key={selection.key} pro={pro} people={people} companyKey={selection.key} onSelect={onSelect} />
        : selection.kind === 'sector' ? <SectorPanel key={selection.key} pro={pro} sectorKey={selection.key} onSelect={onSelect} onRemoveTag={onRemoveTag} />
        : <CirclePanel key={selection.key} model={model} people={people} circleKey={selection.key} onSelect={onSelect} onRemoveTag={onRemoveTag} />}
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

function Tags({ label, values, onPick }: { label: string; values: string[]; onPick?: (v: string) => void }) {
  if (!values.length) return null
  return (
    <div>
      <div className="label mb-2">{label}</div>
      <div className="flex flex-wrap gap-1.5">
        {values.map((v) => onPick ? (
          <button key={v} type="button" className="chip cursor-pointer hover:bg-stone-200" onClick={() => onPick(v)}>{v}</button>
        ) : <span key={v} className="chip">{v}</span>)}
      </div>
    </div>
  )
}

function PersonPanel({ person: p, onSelect }: { person: Person | undefined; onSelect: (s: MapSelection) => void }) {
  if (!p) return <div className="label p-6">essa pessoa não está na sua rede</div>
  const tier = tierOf(p.closeness)
  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center gap-4 pr-8">
        <Avatar name={p.name} photoId={null} size={52} tier={tier} />
        <div className="min-w-0">
          <h2 className="truncate text-lead">{p.name}</h2>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <span className="chip !py-0.5" data-tier={tier}>{p.closeness?.trim() || 'sem proximidade'}</span>
            {p.linkedinUrl && <a className="chip !py-0.5 hover:bg-stone-200" href={p.linkedinUrl} target="_blank" rel="noopener noreferrer">LinkedIn <ExternalLink size={10} /></a>}
          </div>
        </div>
      </div>
      {(p.role || p.company) && (
        <p className="text-[15px]">
          {p.role}{p.role && p.company ? ' · ' : ''}
          {p.company && <button type="button" className="underline-offset-2 hover:underline" onClick={() => onSelect({ kind: 'company', key: companyKey(p.company!) })}>{p.company}</button>}
        </p>
      )}

      <div className="grid grid-cols-2 gap-x-6">
        <Stat label="último contato" value={fmtDay(p.lastContactAt)} />
        <Stat label="próximo contato" value={fmtDay(p.nextContactAt)} />
        <Stat label="experiência" value={p.experience || '—'} />
        <Stat label="alcance da rede" value={p.networkSize || '—'} />
        <Stat label="acesso a capital" value={p.capitalAccess || '—'} />
        <Stat label="relação" value={p.relationshipTypes.join(', ') || '—'} />
      </div>

      {p.circles.length > 0 && (
        <div>
          <div className="label mb-2">círculos</div>
          <div className="flex flex-wrap gap-1.5">
            {p.circles.map((c) => (
              <button key={c} type="button" className="chip cursor-pointer hover:bg-stone-200" onClick={() => onSelect({ kind: 'circle', key: circleKey(c) })}>
                <span className="size-2 rounded-pill" style={{ background: toneFor(circleKey(c)) }} />{c}
              </button>
            ))}
          </div>
        </div>
      )}
      <Tags label="setores" values={p.sectors} onPick={(s) => onSelect({ kind: 'sector', key: sectorKey(s) })} />

      {p.notes && <p className="whitespace-pre-wrap text-[14px] text-metal-700">{p.notes}</p>}

      <Link href={`/network/${p.id}`} className="btn btn-primary w-full gap-2">abrir ficha <ArrowUpRight size={13} /></Link>
    </div>
  )
}

function MemberList({ people, onSelect }: { people: Person[]; onSelect: (s: MapSelection) => void }) {
  return (
    <ul className="space-y-0.5">
      {people.map((p) => (
        <li key={p.id}>
          <button type="button" onClick={() => onSelect({ kind: 'person', id: p.id })} className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-stone-200">
            <Avatar name={p.name} photoId={null} size={26} tier={tierOf(p.closeness)} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] text-ink">{p.name}</span>
              {(p.role || p.company) && <span className="label block truncate !text-[11px]">{[p.role, p.company].filter(Boolean).join(' · ')}</span>}
            </span>
            <span className="chip !px-2 !py-0 !text-[10px]" data-tier={tierOf(p.closeness)}>{TIER_LABEL[tierOf(p.closeness)]}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function CirclePanel({ model, people, circleKey: key, onSelect, onRemoveTag }: { model: MapModel; people: Person[]; circleKey: string; onSelect: (s: MapSelection) => void; onRemoveTag: (kind: TagKind, name: string) => Promise<void> }) {
  const c: MapCircle | undefined = model.circles.find((x) => x.key === key)
  if (!c) return <div className="label p-6">círculo sem ninguém</div>
  const byId = new Map(people.map((p) => [p.id, p]))
  const members = c.members.map((m) => byId.get(m.id)).filter((p): p is Person => !!p)
  return (
    <div className="space-y-6 p-6">
      <div className="pr-8">
        <div className="label mb-2 flex items-center gap-2">
          <span className="size-2.5 rounded-pill" style={{ background: toneFor(c.key) }} /><Orbit size={12} /> círculo
        </div>
        <h2 className="truncate text-lead">{c.name}</h2>
      </div>
      <div className="grid grid-cols-3 gap-x-4">
        <Stat label="pessoas" value={c.size} />
        <Stat label="conhecidas" value={c.knownSize} />
        <Stat label="último contato" value={fmtDay(c.last)} />
      </div>
      {c.size === 0
        ? <EmptyTag noun="grupo" onRemove={() => onRemoveTag('circle', c.name)} />
        : <>
            <MemberList people={members} onSelect={onSelect} />
            <p className="label !text-[11px]">Para mudar quem está aqui, edite o círculo na ficha de cada pessoa.</p>
          </>}
    </div>
  )
}

function CompanyPanel({ pro, people, companyKey: key, onSelect }: { pro: ProModel; people: Person[]; companyKey: string; onSelect: (s: MapSelection) => void }) {
  const company = pro.sectors.flatMap((s) => s.companies).find((c) => c.key === key)
  const members = companyMembers(people, key)
  if (!members.length) return <div className="label p-6">ninguém da sua rede nessa empresa</div>
  const solo = isSoloKey(key)
  const sector = company ? pro.sectors.find((s) => s.key === company.sector) : undefined
  return (
    <div className="space-y-6 p-6">
      <div className="pr-8">
        <div className="label mb-2 flex items-center gap-2">
          <span className="size-2.5 rounded-pill" style={{ background: SECTOR_TONES[company?.sector ?? ''] ?? toneFor(key) }} /><Building2 size={12} /> {solo ? 'sem empresa' : 'empresa'}
        </div>
        <h2 className="truncate text-lead">{solo ? `${SOLO_NAME} em ${sector?.label ?? 'este setor'}` : company?.name ?? members[0].company}</h2>
        {sector && <button type="button" className="label mt-1 hover:text-ink" onClick={() => onSelect({ kind: 'sector', key: sector.key })}>{sector.label}</button>}
      </div>
      <div className="grid grid-cols-3 gap-x-4">
        <Stat label="pessoas" value={members.length} />
        <Stat label="próximos" value={members.filter((p) => tierOf(p.closeness) === 'proximo').length} />
        <Stat label="decisores" value={company?.decisionMakers ?? 0} />
      </div>
      <div>
        <div className="label mb-2">{solo ? 'marcaram o setor e não têm empresa na ficha' : 'quem está lá'}</div>
        <MemberList people={members} onSelect={onSelect} />
      </div>
    </div>
  )
}

function SectorPanel({ pro, sectorKey: key, onSelect, onRemoveTag }: { pro: ProModel; sectorKey: string; onSelect: (s: MapSelection) => void; onRemoveTag: (kind: TagKind, name: string) => Promise<void> }) {
  const s = pro.sectors.find((x) => x.key === key)
  if (!s) return <div className="label p-6">ninguém da sua rede nesse setor</div>
  return (
    <div className="space-y-6 p-6">
      <div className="pr-8">
        <div className="label mb-2 flex items-center gap-2"><span className="size-2.5 rounded-pill" style={{ background: SECTOR_TONES[s.key] ?? toneFor(s.key) }} /> setor</div>
        <h2 className="text-lead">{s.label}</h2>
      </div>
      <div className="grid grid-cols-3 gap-x-4">
        <Stat label="pessoas" value={s.people} />
        <Stat label="conhecidas" value={s.known} />
        <Stat label="empresas" value={s.totalCompanies} />
      </div>
      {s.companies.length === 0 && <EmptyTag noun="setor" onRemove={() => onRemoveTag('sector', s.label)} />}
      <ul className="space-y-0.5">
        {s.companies.map((c) => (
          <li key={c.key}>
            <button type="button" onClick={() => onSelect({ kind: 'company', key: c.key })} className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-stone-200">
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-[14px] ${isSoloKey(c.key) ? 'text-metal-700 italic' : 'text-ink'}`}>{c.name}</span>
                <span className="label block !text-[11px]">{c.people} pessoa{c.people > 1 ? 's' : ''}{c.decisionMakers ? ` · ${c.decisionMakers} decisores` : ''}</span>
              </span>
              {c.close > 0 && <span className="chip !px-2 !py-0 !text-[10px]" data-tier="proximo">{c.close} próx</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Grupo ou setor criado no mapa que ainda não tem ninguém: explica como encher e deixa remover. */
function EmptyTag({ noun, onRemove }: { noun: 'grupo' | 'setor'; onRemove: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function remove() {
    setBusy(true)
    setError(null)
    try { await onRemove() } catch (err) { setError(messageOf(err)); setBusy(false) }
  }
  return (
    <div className="space-y-3">
      <p className="text-[14px] text-metal-700">Este {noun} ainda está vazio. Com ele selecionado, use <strong>Nova pessoa</strong> na barra: ele já vem marcado na ficha. Quem já está na sua rede entra pela ficha da pessoa.</p>
      <button type="button" className="btn w-full" onClick={remove} disabled={busy}>{busy ? 'Removendo…' : `Remover este ${noun}`}</button>
      {error && <p className="net-error" role="alert">{error}</p>}
    </div>
  )
}
