import { describe, expect, it } from 'vitest'
import { authMode, checkPassword, createSession, safeNext, SESSION_DAYS, verifySession } from './auth'

const SECRET = 's'.repeat(40)
const mode = authMode({ password: 'uma senha bem longa', secret: SECRET, production: true })

describe('modo de login', () => {
  it('sem senha: abre em dev, trava em produção', () => {
    expect(authMode({ production: false })).toEqual({ kind: 'open' })
    expect(authMode({ production: true })).toMatchObject({ kind: 'misconfigured' })
  })
  it('senha curta ou segredo curto trava', () => {
    expect(authMode({ password: 'curta', secret: SECRET, production: true })).toMatchObject({ kind: 'misconfigured' })
    expect(authMode({ password: 'uma senha bem longa', secret: 'x', production: false })).toMatchObject({ kind: 'misconfigured' })
    expect(mode.kind).toBe('password')
  })
})

describe('senha e sessão', () => {
  it('confere a senha exata', async () => {
    expect(await checkPassword('uma senha bem longa', mode)).toBe(true)
    expect(await checkPassword('uma senha bem longA', mode)).toBe(false)
    expect(await checkPassword('', mode)).toBe(false)
    expect(await checkPassword('qualquer', { kind: 'open' })).toBe(false)
  })

  it('cookie assinado vale até expirar', async () => {
    const now = Date.UTC(2026, 0, 1)
    const cookie = await createSession(mode, now)
    expect(await verifySession(cookie, mode, now + 1000)).toBe(true)
    expect(await verifySession(cookie, mode, now + SESSION_DAYS * 86400e3 + 1)).toBe(false)
  })

  it('recusa cookie adulterado, vazio ou de outra senha', async () => {
    const now = Date.now()
    const cookie = await createSession(mode, now)
    const [exp, sig] = cookie.split('.')
    expect(await verifySession(undefined, mode)).toBe(false)
    expect(await verifySession('', mode)).toBe(false)
    expect(await verifySession(`${Number(exp) + 86400e3}.${sig}`, mode, now)).toBe(false)
    expect(await verifySession(`${exp}.${sig.slice(0, -1)}A`, mode, now)).toBe(false)
    expect(await verifySession(`abc.${sig}`, mode, now)).toBe(false)
    const other = authMode({ password: 'outra senha bem longa', secret: SECRET, production: true })
    expect(await verifySession(cookie, other, now)).toBe(false)
    const otherSecret = authMode({ password: 'uma senha bem longa', secret: 't'.repeat(40), production: true })
    expect(await verifySession(cookie, otherSecret, now)).toBe(false)
  })

  it('sem senha em produção ninguém entra', async () => {
    const bad = authMode({ production: true })
    expect(await verifySession('123.abc', bad)).toBe(false)
    await expect(createSession(bad)).rejects.toThrow()
  })
})

describe('volta depois do login', () => {
  it('só aceita caminho deste site', () => {
    expect(safeNext('/network/3?x=1')).toBe('/network/3?x=1')
    expect(safeNext('//evil.example')).toBe('/')
    expect(safeNext('/\\evil.example')).toBe('/')
    expect(safeNext('https://evil.example')).toBe('/')
    expect(safeNext(null)).toBe('/')
  })
})
