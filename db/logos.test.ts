import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanDomain, isPlaceholderCompany, knownDomainFor, localLogoFor } from './logos'

describe('logos', () => {
  it('logo local e domínio conhecido', () => {
    expect(localLogoFor('btg pactual')).toBe('btg-white.svg')
    expect(localLogoFor('xyzzy')).toBeNull()
    expect(knownDomainFor('itau bba')).toBe('itaubba.com')
    expect(knownDomainFor('insper ai')).toBe('insper.edu.br')
    expect(knownDomainFor('minerals xyz')).toBeNull() // "mit" não casa dentro de palavra
  })
  it('placeholder não é empresa', () => {
    expect(isPlaceholderCompany('stealth startup')).toBe(true)
    expect(isPlaceholderCompany('Autônomo')).toBe(true)
    expect(isPlaceholderCompany('stealth ventures')).toBe(true)
    expect(isPlaceholderCompany('nubank')).toBe(false)
  })
  it('limpa domínio digitado', () => {
    expect(cleanDomain('https://www.BTGPactual.com/br?x=1')).toBe('btgpactual.com')
    expect(cleanDomain('galapagoscapital.com')).toBe('galapagoscapital.com')
    expect(cleanDomain('não é domínio')).toBeNull()
  })
})

describe('provedores (ordem)', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules() })
  it('local > brandfetch por domínio > logo.dev; sem chave só local', async () => {
    vi.stubEnv('NEXT_PUBLIC_BRANDFETCH_CLIENT_ID', 'bf')
    vi.stubEnv('NEXT_PUBLIC_LOGO_DEV_TOKEN', 'ld')
    const { logoSources } = await import('../lib/logo-sources')
    const withDomain = logoSources({ name: 'Google', logoFile: 'google.svg', domain: 'google.com' })
    expect(withDomain[0]).toBe('/logos/google.svg')
    expect(withDomain[1]).toContain('cdn.brandfetch.io/domain/google.com')
    expect(withDomain[2]).toContain('img.logo.dev/google.com')
    // letreiro branco vira reserva
    expect(logoSources({ name: 'BTG Pactual', logoFile: 'btg-white.svg', domain: 'btgpactual.com' }).at(-1)).toBe('/logos/btg-white.svg')
    expect(logoSources({ name: 'Springs Co' })[0]).toContain('img.logo.dev/name/Springs%20Co')
    expect(logoSources({ name: 'Pax', domain: 'none' })).toEqual([])
  })
  it('sem chave nenhuma', async () => {
    vi.stubEnv('NEXT_PUBLIC_BRANDFETCH_CLIENT_ID', '')
    vi.stubEnv('NEXT_PUBLIC_LOGO_DEV_TOKEN', '')
    const { logoSources } = await import('../lib/logo-sources')
    expect(logoSources({ name: 'Springs Co', domain: 'springs.co' })).toEqual([])
  })
})

describe('bibliotecas abertas', () => {
  it('casa nome idêntico e ignora ambíguos', async () => {
    const { openLogoFor, openLogoSvg } = await import('./logos')
    expect(openLogoFor('Nubank')).toBe('si:nubank')
    expect(openLogoFor('Goldman Sachs')).toBe('si:goldmansachs')
    expect(openLogoFor('Neon')).toBeNull() // lá é o banco de dados, não o banco
    expect(openLogoFor('Nubank Brasil Ltda')).toBeNull() // só nome idêntico
    expect(openLogoSvg('si:nubank')).toMatch(/^<svg[^>]*fill="#[0-9A-Fa-f]{6}"><path d=/)
    expect(openLogoSvg('si:naoexiste')).toBeNull()
    expect(openLogoFor('Elo')).toBe('logos:elo')
    expect(openLogoSvg('logos:microsoft-icon')).toMatch(/^<svg[^>]*viewBox="0 0 \d+ \d+">/)
  })
})
