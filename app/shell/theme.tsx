'use client'
import { Monitor, Moon, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'
import { THEME_KEY } from './boot-script'

// Tema: "sistema" (padrão), claro ou escuro. Fica no navegador; o BOOT_SCRIPT do layout aplica antes da pintura.
type Pref = 'system' | 'light' | 'dark'

function apply(pref: Pref) {
  const dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

const NEXT: Record<Pref, Pref> = { system: 'light', light: 'dark', dark: 'system' }
const LABEL: Record<Pref, string> = { system: 'tema do sistema', light: 'tema claro', dark: 'tema escuro' }
const ICON = { system: Monitor, light: Sun, dark: Moon }

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const [pref, setPref] = useState<Pref>('system')
  useEffect(() => {
    let p: Pref = 'system'
    try { p = (localStorage.getItem(THEME_KEY) as Pref | null) ?? 'system' } catch { /* ignora */ }
    setPref(p)
  }, [])
  // seguindo o sistema: acompanha quando ele muda
  useEffect(() => {
    if (pref !== 'system') return
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const on = () => apply('system')
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [pref])

  const Icon = ICON[pref]
  const next = () => {
    const p = NEXT[pref]
    setPref(p)
    try { if (p === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, p) } catch { /* ignora */ }
    apply(p)
  }
  return (
    <button type="button" onClick={next} className="kith-theme" title={`${LABEL[pref]} (clique pra trocar)`} aria-label={LABEL[pref]}>
      <Icon size={13} />{!compact && <span>{LABEL[pref]}</span>}
    </button>
  )
}
