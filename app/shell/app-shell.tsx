'use client'
import { Menu } from 'lucide-react'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import type { ShellData } from '@/lib/shell-data'
import Sidebar from './sidebar'

const KEY = 'kith.sidebar'

export default function AppShell({ data, children }: { data: ShellData; children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const path = usePathname()
  const fullBleed = path === '/map' || path === '/chat' || path.startsWith('/chat/')

  // preferência por navegador; storage pode não existir (aba privada)
  useEffect(() => {
    try { setCollapsed(localStorage.getItem(KEY) === 'collapsed') } catch { /* ignora */ }
  }, [])
  useEffect(() => setDrawer(false), [path])
  const toggle = () => setCollapsed((v) => {
    try { localStorage.setItem(KEY, v ? 'open' : 'collapsed') } catch { /* ignora */ }
    return !v
  })

  return (
    <div className="kith-shell" data-collapsed={collapsed || undefined} data-drawer={drawer || undefined}>
      <div className="kith-shell__scrim" onClick={() => setDrawer(false)} aria-hidden />
      <aside className="kith-shell__aside"><Sidebar data={data} collapsed={collapsed} onToggle={toggle} /></aside>
      <main className="kith-shell__main" data-bleed={fullBleed || undefined}>
        <button type="button" className="kith-shell__menu" onClick={() => setDrawer(true)} aria-label="Abrir menu"><Menu size={18} /></button>
        {fullBleed ? children : <div className="kith-shell__content">{children}</div>}
      </main>
    </div>
  )
}
