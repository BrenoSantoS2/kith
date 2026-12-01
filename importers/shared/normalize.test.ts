import { describe, expect, it } from 'vitest'
import { appleToIso, fixMojibake, fixMojibakeDeep, normalizeEmail, normalizeName, normalizePhone } from './normalize'

describe('normalizePhone', () => {
  it('celular BR com 9', () => {
    expect(normalizePhone('(11) 98765-4321')).toEqual({ raw: '(11) 98765-4321', e164: '+5511987654321', match_key: '+551187654321' })
  })
  it('celular BR sem 9 (JID antigo) tem a mesma match_key', () => {
    expect(normalizePhone('+55 11 8765-4321')?.match_key).toBe('+551187654321')
    expect(normalizePhone('+5511987654321')?.match_key).toBe(normalizePhone('551187654321', 'BR')?.match_key ?? normalizePhone('+551187654321')?.match_key)
  })
  it('fixo BR não perde dígito', () => {
    expect(normalizePhone('(11) 3333-4444')).toMatchObject({ e164: '+551133334444', match_key: '+551133334444' })
  })
  it('internacional', () => {
    expect(normalizePhone('+1 (415) 555-2671')).toMatchObject({ e164: '+14155552671', match_key: '+14155552671' })
    expect(normalizePhone('0044 20 7946 0958')).toMatchObject({ e164: '+442079460958' })
  })
  it('vazio vira null', () => {
    expect(normalizePhone('')).toBeNull()
    expect(normalizePhone(null)).toBeNull()
    expect(normalizePhone('abc')).toBeNull()
  })
})

describe('outros', () => {
  it('email', () => expect(normalizeEmail('  Joao@Acme.COM ')).toBe('joao@acme.com'))
  it('nome', () => expect(normalizeName('  João   da  Silva ')).toBe('João da Silva'))
  it('nome com "undefined" literal do export', () => {
    expect(normalizeName('Aurelius undefined')).toBe('Aurelius')
    expect(normalizeName('undefined')).toBeNull()
  })
  it('mojibake do IG', () => {
    expect(fixMojibake('JoÃ£o ConceiÃ§Ã£o')).toBe('João Conceição')
    expect(fixMojibake('João')).toBe('João') // já correto: não mexe
    expect(fixMojibake('plain')).toBe('plain')
    expect(fixMojibakeDeep({ a: ['ZÃ©'] })).toEqual({ a: ['Zé'] })
  })
  it('data Apple', () => expect(appleToIso(0)).toBe('2001-01-01T00:00:00.000Z'))
})
