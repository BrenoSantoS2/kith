import { describe, expect, it } from 'vitest'
import { activeNavHrefs, isShellSection, NAV_ITEMS, shellBackLabel } from './nav'

describe('navegação do shell', () => {
  it('tem só mapa, rede e configurações', () => {
    expect(NAV_ITEMS.map((item) => [item.href, item.label])).toEqual([
      ['/map', 'Mapa'],
      ['/network', 'Minha rede'],
      ['/settings', 'Configurações'],
    ])
  })

  it('acende um item só', () => {
    const cases: [string, string][] = [
      ['/map', '/map'],
      ['/network/map', '/map'],
      ['/network', '/network'],
      ['/network/12', '/network'],
      ['/settings', '/settings'],
    ]
    for (const [path, href] of cases) expect(activeNavHrefs(path)).toEqual([href])
    expect(activeNavHrefs('/')).toEqual([])
    expect(activeNavHrefs('/login')).toEqual([])
  })

  it('rotula a seção e o voltar', () => {
    expect(isShellSection('/map')).toBe(true)
    expect(isShellSection('/network')).toBe(true)
    expect(isShellSection('/network/12')).toBe(false)
    expect(shellBackLabel('/map')).toBe('Mapa')
    expect(shellBackLabel('/network')).toBe('Minha rede')
    expect(shellBackLabel('/network/12')).toBe('Ficha')
  })
})
