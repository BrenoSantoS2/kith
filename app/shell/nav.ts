/** Itens da barra. Um mapa só (/map), feito com as pessoas de Minha rede. */
export const NAV_ITEMS = [
  { href: '/chat', label: 'Chat' },
  { href: '/map', label: 'Mapa' },
  { href: '/network', label: 'Minha rede' },
  { href: '/matches', label: 'Revisar' },
  { href: '/import', label: 'Importar' },
  { href: '/settings', label: 'Configurações' },
] as const

export type NavHref = (typeof NAV_ITEMS)[number]['href']

/** Um item só. Perfis, empresas e círculos importados continuam contando como Mapa. */
export function isNavActive(path: string, href: string): boolean {
  if (href === '/map') return path === '/map' || path === '/network/map' || /^\/(contacts|companies|circles)\//.test(path)
  if (href === '/network') return path === '/network' || (/^\/network\/[^/]+$/.test(path) && path !== '/network/map')
  return path === href || path.startsWith(`${href}/`)
}

export function activeNavHrefs(path: string): NavHref[] {
  return NAV_ITEMS.filter((item) => isNavActive(path, item.href)).map((item) => item.href)
}

/** Seções da barra: entrar nelas zera o voltar. A ficha /network/:id não é seção. */
export function isShellSection(path: string): boolean {
  return path === '/' || NAV_ITEMS.some((item) => item.href === path) || path === '/me'
    || path === '/chat' || path.startsWith('/chat/')
}

export function shellBackLabel(path: string): string {
  if (path === '/chat' || path.startsWith('/chat/')) return 'Chat'
  if (path.startsWith('/contacts/')) return 'Perfil'
  if (path.startsWith('/companies/')) return 'Empresa'
  if (path.startsWith('/circles/')) return 'Círculo'
  if (path === '/network') return 'Minha rede'
  if (path.startsWith('/network/')) return 'Ficha'
  return NAV_ITEMS.find((item) => item.href === path)?.label ?? (path === '/me' ? 'Seu perfil' : 'Voltar')
}
