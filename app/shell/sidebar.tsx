'use client'
import { GitMerge, HardDriveDownload, MessageCircle, Network, PanelLeftClose, PanelLeftOpen, Settings, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ShellData } from '@/lib/shell-data'
import { KithMark } from '../kith-mark'
import { ThemeToggle } from './theme'
import { useActiveIndicator, useGlide } from './glide'

const NAV: { href: string; label: string; Icon: LucideIcon }[] = [
  { href: '/chat', label: 'Chat', Icon: MessageCircle },
  { href: '/map', label: 'Mapa', Icon: Network },
  { href: '/matches', label: 'Revisar', Icon: GitMerge },
  { href: '/import', label: 'Importar', Icon: HardDriveDownload },
  { href: '/settings', label: 'Configurações', Icon: Settings },
]

function isActive(path: string, href: string) {
  // pessoa, empresa e círculo são detalhes do mapa
  if (href === '/map') return path === '/map' || /^\/(contacts|companies|circles)\//.test(path)
  return path === href || path.startsWith(href + '/')
}

export default function Sidebar({ data, collapsed, onToggle }: { data: ShellData; collapsed: boolean; onToggle: () => void }) {
  const path = usePathname()
  const nav = useGlide()
  const navRef = nav.host
  const activeIndex = NAV.findIndex((n) => isActive(path, n.href))
  const indicator = useActiveIndicator(navRef, activeIndex, [collapsed])

  const initial = (data.self ?? 'K').trim()[0]?.toUpperCase()

  return (
    <nav className="kith-sidebar" data-collapsed={collapsed || undefined} aria-label="Navegação">
      <div className="kith-sidebar__head">
        <Link href="/map" className="kith-sidebar__brand" title="Kith">
          <span className="kith-sidebar__mark"><KithMark size={17} /></span>
          {!collapsed && <span className="text-item font-semibold tracking-[-0.03em] text-ink">Kith</span>}
        </Link>
        <button type="button" onClick={onToggle} className="kith-sidebar__toggle" aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}>
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>

      <Link href="/me" className="kith-sidebar__profile" data-active={path === '/me' || undefined} title={collapsed ? data.self ?? undefined : undefined}>
        {data.selfPhoto ? <span className="kith-sidebar__avatar overflow-hidden"><img src={`/api/photo/${data.selfPhoto}`} alt="" className="size-full object-cover" /></span> : <span className="kith-sidebar__avatar">{initial}</span>}
        {!collapsed && (
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-medium text-ink">{data.self ?? 'Você'}</span>
            <span className="label block truncate !text-[11px]" title={`${data.counts.proximo} próximos · ${data.counts.conhecido} conhecidos`}>{data.counts.proximo} próx · {data.counts.conhecido} conhec.</span>
          </span>
        )}
      </Link>

      <div ref={navRef} className="kith-sidebar__nav" {...nav.bind}>
        {nav.box && <span className="kith-glide" style={{ transform: `translateY(${nav.box.top}px)`, height: nav.box.height }} />}
        {activeIndex >= 0 && !collapsed && <span ref={indicator} className="kith-sidebar__indicator" />}
        {NAV.map(({ href, label, Icon }) => {
          const active = isActive(path, href)
          return (
            <Link key={href} href={href} data-glide aria-current={active ? 'page' : undefined} title={collapsed ? label : undefined}
              className="kith-sidebar__item" data-active={active || undefined}>
              <Icon size={18} strokeWidth={1.8} className="kith-sidebar__icon" />
              {!collapsed && <span className="truncate">{label}</span>}
              {href === '/matches' && data.counts.pending > 0 && <span className="kith-sidebar__badge" data-collapsed={collapsed || undefined}>{data.counts.pending}</span>}
            </Link>
          )
        })}
      </div>

      <div className="kith-sidebar__foot">
        <ThemeToggle compact={collapsed} />
        {!collapsed ? (
          <>
            <span className="flex items-center gap-2"><span className="size-1.5 rounded-pill bg-metal-600" />{data.chat ? 'dados locais · chat via API' : 'local · nada sai da máquina'}</span>
            {data.lastImport && <span>importado {new Date(data.lastImport).toLocaleDateString('pt-BR')}</span>}
          </>
        ) : <span className="size-1.5 rounded-pill bg-metal-600" title={data.chat ? 'dados locais · chat via API' : 'local · nada sai da máquina'} />}
      </div>
    </nav>
  )
}
