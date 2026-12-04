'use client'
import { ChevronLeft, Menu } from 'lucide-react'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import type { ShellData } from '@/lib/shell-data'
import Sidebar from './sidebar'

const KEY = 'kith.sidebar'

// Botão de voltar: só nas telas de detalhe (pessoa, empresa, círculo) a que se chegou vindo de outra tela, como no
// iPhone. Trocar de seção pela barra lateral (chat, mapa, importar…) não cria um "voltar": zera o histórico.
const isSection = (p: string) => ['/', '/map', '/matches', '/import', '/settings', '/me'].includes(p) || p === '/chat' || p.startsWith('/chat/')
function backLabel(p: string): string {
  if (p === '/chat' || p.startsWith('/chat/')) return 'Chat'
  if (p.startsWith('/contacts/')) return 'Perfil'
  if (p.startsWith('/companies/')) return 'Empresa'
  if (p.startsWith('/circles/')) return 'Círculo'
  return ({ '/map': 'Mapa', '/matches': 'Revisar', '/import': 'Importar', '/settings': 'Configurações', '/me': 'Seu perfil' } as Record<string, string>)[p] ?? 'Voltar'
}
/** Pilha das telas desta janela: volta pra trás tira a de cima; entrar numa seção recomeça. */
function useBackTarget(path: string): string | null {
  const stack = useRef<string[]>([])
  const [target, setTarget] = useState<string | null>(null)
  useEffect(() => {
    const st = stack.current
    if (isSection(path)) stack.current = [path]
    else if (st[st.length - 2] === path) st.pop()
    else if (st[st.length - 1] !== path) st.push(path)
    const s = stack.current
    setTarget(!isSection(path) && s.length > 1 ? s[s.length - 2] : null)
  }, [path])
  return target
}

export default function AppShell({ data, children }: { data: ShellData; children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const path = usePathname()
  const router = useRouter()
  const back = useBackTarget(path)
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
      <main className="kith-shell__main" data-bleed={fullBleed || undefined} data-back={back ? true : undefined}>
        <button type="button" className="kith-shell__menu" onClick={() => setDrawer(true)} aria-label="Abrir menu"><Menu size={18} /></button>
        {back && (
          // fica flutuando no canto (o conteúdo rola por baixo do vidro) e não ocupa espaço na página
          <div className="kith-back-wrap">
            <button key={back} type="button" className="kith-back" onClick={() => router.back()} aria-label={`Voltar pra ${backLabel(back)}`}>
              <ChevronLeft size={16} strokeWidth={2.4} />{backLabel(back)}
            </button>
          </div>
        )}
        {fullBleed ? children : <div className="kith-shell__content">{children}</div>}
      </main>
    </div>
  )
}
