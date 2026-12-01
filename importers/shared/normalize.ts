import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js'

export type Phone = { raw: string; e164: string | null; match_key: string | null }

/** Celular BR com nono dígito: +55 DD 9XXXX-XXXX -> +55 DD XXXX-XXXX. */
export function brMatchKey(e164: string): string {
  const m = e164.match(/^\+55(\d{2})9([6-9]\d{7})$/)
  return m ? `+55${m[1]}${m[2]}` : e164
}

export function normalizePhone(raw: unknown, region: CountryCode = 'BR'): Phone | null {
  if (raw == null) return null
  const r = String(raw).trim()
  let s = r.replace(/^tel:/i, '').replace(/[^\d+]/g, '')
  if (!s.replace(/\+/g, '')) return null
  if (s.startsWith('00')) s = '+' + s.slice(2)
  const p = parsePhoneNumberFromString(s, region)
  if (!p) {
    const digits = s.replace(/\D/g, '')
    return { raw: r, e164: null, match_key: digits || null }
  }
  return { raw: r, e164: p.number, match_key: brMatchKey(p.number) }
}

export function normalizeEmail(raw: unknown): string | null {
  if (raw == null) return null
  const e = String(raw).trim().replace(/^mailto:/i, '').toLowerCase()
  return e.includes('@') ? e : null
}

export function normalizeName(raw: unknown): string | null {
  if (raw == null) return null
  const n = String(raw).normalize('NFC').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    // exports às vezes trazem o literal "undefined"/"null" no lugar de um campo vazio
    .replace(/(^|\s)(undefined|null)(?=\s|$)/gi, ' ')
    .replace(/\s+/g, ' ').trim()
  return n || null
}

/** Instagram exporta UTF-8 interpretado como latin-1 ("Ã£" no lugar de "ã"). */
export function fixMojibake(s: string): string {
  if (!/[\u0080-ÿ]/.test(s) || /[^\u0000-ÿ]/.test(s)) return s
  const out = Buffer.from(s, 'latin1').toString('utf8')
  return out.includes('�') ? s : out
}

export function fixMojibakeDeep<T>(v: T): T {
  if (typeof v === 'string') return fixMojibake(v) as T
  if (Array.isArray(v)) return v.map(fixMojibakeDeep) as T
  if (v && typeof v === 'object') {
    const o: Record<string, unknown> = {}
    for (const [k, val] of Object.entries(v)) o[k] = fixMojibakeDeep(val)
    return o as T
  }
  return v
}

export function toIso(v: unknown): string | null {
  if (v == null || v === '') return null
  const d = v instanceof Date ? v : new Date(v as string | number)
  return isNaN(d.getTime()) ? null : d.toISOString()
}

const APPLE_EPOCH = 978307200
export function appleToIso(sec: unknown): string | null {
  if (sec == null || sec === '') return null
  return toIso((Number(sec) + APPLE_EPOCH) * 1000)
}

/** Lowercase sem acento, pra busca. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}
