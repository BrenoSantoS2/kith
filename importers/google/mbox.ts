// Leitor de .mbox em streaming: só os CABEÇALHOS de cada email. O corpo é pulado sem ser guardado.
// Síncrono e em blocos, pra aguentar o "Todos os e-mails" do Takeout (vários GB) sem estourar memória.
import fs from 'node:fs'

export type MailHeaders = Record<string, string>

export function forEachMessage(file: string, onMessage: (h: MailHeaders) => void) {
  const fd = fs.openSync(file, 'r')
  const buf = Buffer.alloc(1 << 20)
  let rest = ''
  let inHeaders = false
  let prevBlank = true
  let headers: string[] = []
  const flush = () => {
    if (!headers.length) return
    const h: MailHeaders = {}
    for (const line of headers) {
      const i = line.indexOf(':')
      if (i <= 0) continue
      const k = line.slice(0, i).trim().toLowerCase()
      if (!(k in h)) h[k] = line.slice(i + 1).trim()
    }
    headers = []
    onMessage(h)
  }
  const onLine = (raw: string) => {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    if (line.startsWith('From ') && prevBlank) { // separador de mensagem (mboxrd escapa ">From " no corpo)
      if (inHeaders) flush()
      inHeaders = true
      headers = []
      prevBlank = false
      return
    }
    if (inHeaders) {
      if (line === '') { flush(); inHeaders = false }
      else if (/^[ \t]/.test(line) && headers.length) headers[headers.length - 1] += ' ' + line.trim()
      else headers.push(line)
    }
    prevBlank = line === ''
  }
  try {
    let n: number
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      const chunk = rest + buf.toString('latin1', 0, n) // latin1: bytes intactos, decodifica só o que usa
      const lines = chunk.split('\n')
      rest = lines.pop() ?? ''
      for (const l of lines) onLine(l)
    }
    if (rest) onLine(rest)
    if (inHeaders) flush()
  } finally {
    fs.closeSync(fd)
  }
}

/** Cabeçalho lido como latin1 -> texto UTF-8, com encoded-words RFC 2047 (=?UTF-8?B?...?=). */
export function decodeHeader(v: string): string {
  const utf8 = Buffer.from(v, 'latin1').toString('utf8')
  const base = utf8.includes('�') ? v : utf8
  return base.replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=\s*(?==\?)|=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_m, c1, e1, t1, c2, e2, t2) => {
    const charset = (c1 ?? c2).toLowerCase(), enc = (e1 ?? e2).toUpperCase(), text = t1 ?? t2
    const bytes = enc === 'B' ? Buffer.from(text, 'base64')
      : Buffer.from(text.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (_x: string, hx: string) => String.fromCharCode(parseInt(hx, 16))), 'latin1')
    return bytes.toString(/^(utf-?8|us-ascii)$/.test(charset) ? 'utf8' : 'latin1')
  })
}

export type Address = { email: string; name: string | null }

/** "Ana <ana@x.com>, \"Silva, Bruno\" <b@y.com>, c@z.com" */
export function parseAddresses(v: string | undefined): Address[] {
  if (!v) return []
  const out: Address[] = []
  let cur = '', q = false, angle = false
  const push = () => {
    const s = cur.trim()
    cur = ''
    if (!s) return
    const m = s.match(/^(.*?)<([^>]+)>\s*$/)
    const email = (m ? m[2] : s).trim().replace(/^mailto:/i, '').toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return
    const name = m ? decodeHeader(m[1].trim().replace(/^"|"$/g, '').trim()) : null
    out.push({ email, name: name && name.toLowerCase() !== email ? name : null })
  }
  for (const ch of v) {
    if (ch === '"') q = !q
    if (ch === '<') angle = true
    if (ch === '>') angle = false
    if (ch === ',' && !q && !angle) push()
    else cur += ch
  }
  push()
  return out
}
