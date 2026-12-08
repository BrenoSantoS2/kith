'use client'
// Nós do mapa. O tamanho de cada card é fixado pelo layout (lib/map-graph.ts), então
// o texto aqui é truncado, nunca quebra linha e aumenta o card. Handles existem só
// porque o React Flow exige; a FloatingEdge ignora a posição deles.
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { Briefcase, Building, Building2, Clock3, Cpu, Crown, Factory, Flag, GraduationCap, HeartPulse, Landmark, Lightbulb, Megaphone, MessagesSquare, Orbit, Scale, Shapes, Snowflake, UsersRound, Zap } from 'lucide-react'
import { memo, type CSSProperties } from 'react'
import { initials } from '@/lib/initials'
import { Avatar } from '../avatar'
import CompanyLogo from '../company-logo'
import type { CommunityNode, CompanyNode, MoreCompaniesNode, MoreNode, PersonNode, SectionNode, YouNode } from '@/lib/map-graph'
import { SUBSECTORS } from '@/lib/taxonomy'

const tone = (color: string) => ({ '--tone': color }) as CSSProperties

function Handles() {
  return (
    <>
      <Handle type="target" position={Position.Left} className="map-handle" isConnectable={false} />
      <Handle type="source" position={Position.Right} className="map-handle" isConnectable={false} />
    </>
  )
}



export const YouNodeView = memo(function YouNodeView({ data }: NodeProps<YouNode>) {
  const name = data.name?.trim()
  return (
    <div className="map-you">
      <Handles />
      <div className="flex items-center gap-3">
        <span className="map-you-avatar">{name ? initials(name) : 'EU'}</span>
        <div className="min-w-0">
          <div className="truncate text-item font-semibold tracking-[-0.03em] text-on-dark">{name ?? 'Você'}</div>
          <div className="font-mono text-[11px] text-on-dark-muted">você</div>
        </div>
      </div>
      <div className="flex gap-4 font-mono text-[12px] text-on-dark-muted">
        <span><b className="font-medium text-on-dark">{data.proximo}</b> próximos</span>
        <span><b className="font-medium text-on-dark">{data.conhecido}</b> conhecidos</span>
        <span><b className="font-medium text-on-dark">{data.circles}</b> círculos</span>
      </div>
    </div>
  )
})

export const PersonNodeView = memo(function PersonNodeView({ data }: NodeProps<PersonNode>) {
  const meta = data.coolingDays != null
    ? `há ${data.coolingDays} dias`
    : [data.company, data.msgTotal ? `${data.msgTotal} msgs` : null, !data.company && data.circles > 1 ? `${data.circles} círculos` : null].filter(Boolean).join(' · ') || (data.tier === 'proximo' ? 'próximo' : 'conhecido')
  return (
    <div className="map-card map-person" style={tone(data.tone)} data-tier={data.tier}>
      <Handles />
      <Avatar name={data.name} photoId={data.photoId} tier={data.tier} />
      <div className="min-w-0 flex-1">
        <div className="map-person-name" title={data.name}>{data.name}</div>
        <div className="map-person-meta">
          {data.coolingDays != null && <Clock3 size={10} />}
          {data.linkedin && <span className="map-in" title="Também no LinkedIn">in</span>}
          {meta}
        </div>
      </div>
    </div>
  )
})

export const MoreNodeView = memo(function MoreNodeView({ data }: NodeProps<MoreNode>) {
  return (
    <div className="map-card map-more" style={tone(data.tone)}>
      <Handles />
      <span className="font-mono text-[13px] text-ink">+{data.count}</span>
      <span className="font-mono text-[11px] text-metal-600">ver o círculo</span>
    </div>
  )
})

const ROLE_ICON = { direct: MessagesSquare, cooling: Snowflake, communities: UsersRound, circle: Orbit, sector: Briefcase, decision: Crown } as const

const SECTOR_ICON: Record<string, typeof Briefcase> = {
  financas: Landmark, tech: Cpu, consultoria: Lightbulb, juridico: Scale, educacao: GraduationCap, industria: Factory,
  marketing: Megaphone, imobiliario: Building, energia: Zap, saude: HeartPulse, publico: Flag, outros: Shapes,
}

export const SectionNodeView = memo(function SectionNodeView({ data }: NodeProps<SectionNode>) {
  if (data.role === 'sector') {
    const SectorIcon = SECTOR_ICON[data.sectorKey ?? ''] ?? Briefcase
    return (
      <div className="map-section map-sector" style={tone(data.tone)} data-role="sector" data-clickable="">
        <Handles />
        <div className="map-sector-head">
          <span className="map-sector-icon"><SectorIcon size={20} strokeWidth={2} /></span>
          <div className="min-w-0">
            <div className="map-sector-title" title={data.label}>{data.label}</div>
            <div className="map-sector-caption">{data.count} {data.count === 1 ? 'conhecido' : 'conhecidos'}{data.caption ? ` · ${data.caption}` : ''}</div>
          </div>
        </div>
      </div>
    )
  }
  const Icon = data.circleKind === 'empresa' ? Building2 : ROLE_ICON[data.role]
  return (
    <div className="map-section" style={tone(data.tone)} data-role={data.role} data-clickable={data.circleKey || data.sectorKey ? '' : undefined}>
      <Handles />
      <div className="map-section-head">
        <Icon size={13} className="map-section-icon" />
        <span className="map-section-label" title={data.label}>{data.label}</span>
        <span className="map-section-count">{data.count}</span>
        {data.caption && <span className="map-section-caption">{data.caption}</span>}
      </div>
    </div>
  )
})

export const CommunityNodeView = memo(function CommunityNodeView({ data }: NodeProps<CommunityNode>) {
  return (
    <div className="map-card map-community">
      <Handles />
      <div className="map-person-name" title={data.name}>{data.name}</div>
      <div className="map-person-meta">{data.size} membros · {data.knownSize} conhecidos{data.msgs ? ` · ${data.msgs} msgs` : ''}</div>
    </div>
  )
})

export const CompanyNodeView = memo(function CompanyNodeView({ data }: NodeProps<CompanyNode>) {
  return (
    <div className="map-card map-company" style={tone(data.tone)} data-best={data.bestTier}>
      <Handles />
      <div className="flex items-start justify-between gap-2">
        {data.key.startsWith('~solo:')
          ? <span className="company-logo" style={{ width: 30, height: 30 }} title="Pessoas deste setor sem empresa na ficha"><UsersRound size={15} /></span>
          : <CompanyLogo name={data.name} logoFile={data.logoFile} domain={data.domain} size={30} />}
        <div className="min-w-0 flex-1">
          <div className="map-person-name !text-[15px]" title={data.name}>{data.name}</div>
          <div className="map-person-meta">{data.subsector ? SUBSECTORS[data.subsector] : `${data.people} pessoas`}</div>
        </div>
        {data.close > 0 && <span className="map-company-close" title={`${data.close} próximo(s) seu(s) lá`}>{data.close}</span>}
      </div>
      <div className="mt-auto flex items-center gap-2">
        <span className="flex">
          {data.top.map((p, i) => (
            <span key={p.id} className="relative flex rounded-pill ring-2 ring-stone-50" style={{ marginLeft: i ? -7 : 0, zIndex: 5 - i }}>
              <Avatar name={p.name} photoId={p.photoId} tier={p.tier} size={24} />
            </span>
          ))}
        </span>
        <span className="map-person-meta">
          {data.people} pessoa{data.people > 1 ? 's' : ''}{data.decisionMakers ? ` · ${data.decisionMakers} decisor${data.decisionMakers > 1 ? 'es' : ''}` : ''}
        </span>
      </div>
    </div>
  )
})

export const MoreCompaniesNodeView = memo(function MoreCompaniesNodeView({ data }: NodeProps<MoreCompaniesNode>) {
  return (
    <div className="map-card map-more" style={tone(data.tone)}>
      <Handles />
      <span className="font-mono text-[13px] text-ink">+{data.count} empresas</span>
      <span className="font-mono text-[11px] text-metal-600">ver o setor</span>
    </div>
  )
})

export const nodeTypes = {
  company: CompanyNodeView,
  moreCompanies: MoreCompaniesNodeView,
  you: YouNodeView,
  person: PersonNodeView,
  more: MoreNodeView,
  section: SectionNodeView,
  community: CommunityNodeView,
}
