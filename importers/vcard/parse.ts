export type VProp = { name: string; params: Record<string, string[]>; value: string }

function decodeQP(s: string, charset: string): string {
  const bytes: number[] = []
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3))) {
      bytes.push(parseInt(s.slice(i + 1, i + 3), 16))
      i += 2
    } else bytes.push(s.charCodeAt(i) & 0xff)
  }
  const enc = /^(utf-?8)?$/i.test(charset) ? 'utf8' : 'latin1'
  return Buffer.from(bytes).toString(enc)
}

function splitUnescaped(s: string, sep: string): string[] {
  const out: string[] = []
  let cur = ''
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && i + 1 < s.length) { cur += s[i] + s[i + 1]; i++ } else if (s[i] === sep) { out.push(cur); cur = '' } else cur += s[i]
  }
  out.push(cur)
  return out
}

export function unescapeText(s: string): string {
  return s.replace(/\\([nN,;:\\])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c))
}

/** Componentes de N / ORG (separados por ; não escapado). */
export function components(v: string): string[] {
  return splitUnescaped(v, ';').map(unescapeText)
}

function isQP(line: string) {
  const head = line.slice(0, line.indexOf(':') >= 0 ? line.indexOf(':') : line.length)
  return /QUOTED-PRINTABLE/i.test(head)
}

/** Parser vCard 2.1/3.0/4.0: line folding, QP, params, grupos (item1.TEL). */
export function parseVcards(text: string): VProp[][] {
  const raw = text.replace(/^﻿/, '').split(/\r\n|\r|\n/)
  const lines: string[] = []
  for (const l of raw) {
    const last = lines.length - 1
    if ((l.startsWith(' ') || l.startsWith('\t')) && last >= 0) { lines[last] += l.slice(1); continue }
    if (last >= 0 && isQP(lines[last]) && lines[last].endsWith('=')) { lines[last] = lines[last].slice(0, -1) + l; continue }
    lines.push(l)
  }
  const cards: VProp[][] = []
  let cur: VProp[] | null = null
  for (const line of lines) {
    if (!line.trim()) continue
    const colon = line.indexOf(':')
    if (colon < 0) continue
    const [nameRaw, ...paramParts] = splitUnescaped(line.slice(0, colon), ';')
    const name = nameRaw.replace(/^.*\./, '').toUpperCase()
    let value = line.slice(colon + 1)
    if (name === 'BEGIN' && /^vcard$/i.test(value.trim())) { cur = []; continue }
    if (name === 'END' && /^vcard$/i.test(value.trim())) { if (cur) cards.push(cur); cur = null; continue }
    if (!cur) continue
    const params: Record<string, string[]> = {}
    for (const p of paramParts) {
      const eq = p.indexOf('=')
      const k = (eq >= 0 ? p.slice(0, eq) : 'TYPE').toUpperCase()
      const vals = (eq >= 0 ? p.slice(eq + 1) : p).replace(/^"|"$/g, '').split(',')
      ;(params[k] ??= []).push(...vals.map((v) => v.toUpperCase()))
    }
    if (params.ENCODING?.includes('QUOTED-PRINTABLE') || params.TYPE?.includes('QUOTED-PRINTABLE')) {
      value = decodeQP(value, params.CHARSET?.[0] ?? 'utf-8')
    }
    cur.push({ name, params, value })
  }
  return cards
}
