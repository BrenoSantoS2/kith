import { describe, expect, it } from 'vitest'
import { activeNavHrefs, isShellSection, NAV_ITEMS, shellBackLabel } from './nav'

describe('navegação do shell', () => {
  it('tem um mapa só', () => {
    expect(NAV_ITEMS.map((item) => [item.href, item.label])).toEqual([
      ['/chat', 'Chat'],
      ['/map', 'Mapa'],
      ['/network', 'Minha rede'],
      ['/matches', 'Revisar'],
      ['/import', 'Importar'],
      ['/settings', 'Configurações'],
    ])
  })

  it('acende um item só', () => {
    const cases: [string, string][] = [
      ['/map', '/map'],
      ['/network/map', '/map'],
      ['/network', '/network'],
      ['/network/12', '/network'],
      ['/contacts/4', '/map'],
      ['/companies/acme', '/map'],
      ['/circles/amigos', '/map'],
      ['/chat', '/chat'],
      ['/chat/9', '/chat'],
      ['/matches', '/matches'],
      ['/import', '/import'],
      ['/settings', '/settings'],
    ]
    for (const [path, href] of cases) expect(activeNavHrefs(path)).toEqual([href])
    expect(activeNavHrefs('/me')).toEqual([])
    expect(activeNavHrefs('/')).toEqual([])
  })

  it('rotula a seção e o voltar', () => {
    expect(isShellSection('/map')).toBe(true)
    expect(isShellSection('/network')).toBe(true)
    expect(isShellSection('/chat/3')).toBe(true)
    expect(isShellSection('/network/12')).toBe(false)
    expect(isShellSection('/contacts/4')).toBe(false)
    expect(shellBackLabel('/map')).toBe('Mapa')
    expect(shellBackLabel('/network')).toBe('Minha rede')
    expect(shellBackLabel('/network/12')).toBe('Ficha')
    expect(shellBackLabel('/contacts/4')).toBe('Perfil')
  })
})
