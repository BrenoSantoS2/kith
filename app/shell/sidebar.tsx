'use client'
import { LogOut, Network, PanelLeftClose, PanelLeftOpen, Settings, Users, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ShellData } from '@/lib/shell-data'
import { KithMark } from '../kith-mark'
import { ThemeToggle } from './theme'
import { useActiveIndicator, useGlide } from './glide'
import { isNavActive, NAV_ITEMS, type NavHref } from './nav'

const ICONS = {
  '/map': Network,
  '/network': Users,
  '/settings': Settings,
} satisfies Record<NavHref, LucideIcon>

async function signOut() {
  await fetch('/api/session', { method: 'DELETE' }).catch(() => null)
  window.location.assign('/login')
}

export default function Sidebar({ data, collapsed, onToggle }: { data: ShellData; collapsed: boolean; onToggle: () => void }) {
  const path = usePathname()
  const nav = useGlide()
  const navRef = nav.host
  const activeIndex = NAV_ITEMS.findIndex((item) => isNavActive(path, item.href))
  const indicator = useActiveIndicator(navRef, activeIndex, [collapsed])
  const summary = `${data.counts.total} pessoas · ${data.counts.proximo} próximas`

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

      <div ref={navRef} className="kith-sidebar__nav" {...nav.bind}>
        {nav.box && <span className="kith-glide" style={{ transform: `translateY(${nav.box.top}px)`, height: nav.box.height }} />}
        {activeIndex >= 0 && !collapsed && <span ref={indicator} className="kith-sidebar__indicator" />}
        {NAV_ITEMS.map(({ href, label }) => {
          const Icon = ICONS[href]
          const active = isNavActive(path, href)
          return (
            <Link key={href} href={href} data-glide aria-current={active ? 'page' : undefined} title={collapsed ? label : undefined}
              className="kith-sidebar__item" data-active={active || undefined}>
              <Icon size={18} strokeWidth={1.8} className="kith-sidebar__icon" />
              {!collapsed && <span className="truncate">{label}</span>}
            </Link>
          )
        })}
      </div>

      <div className="kith-sidebar__foot">
        <ThemeToggle compact={collapsed} />
        {!collapsed && <span className="flex items-center gap-2"><span className="size-1.5 rounded-pill bg-metal-600" />{summary}</span>}
        {data.canSignOut && (
          <button type="button" onClick={signOut} className="flex items-center gap-2 hover:text-ink" title="Sair">
            <LogOut size={14} />{!collapsed && 'Sair'}
          </button>
        )}
      </div>
    </nav>
  )
}
