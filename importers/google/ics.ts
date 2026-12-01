// Parser .ics mínimo (RFC 5545) pro que importa: quem estava na reunião e quando.
// O título/descrição da reunião NÃO é lido.

export type IcsParty = { email: string; name: string | null; partstat: string | null }
export type IcsEvent = {
  uid: string | null
  recurrenceId: string | null
  start: string | null
  status: string | null
  organizer: IcsParty | null
  attendees: IcsParty[]
}
export type IcsCalendar = { name: string | null; events: IcsEvent[] }

/** Separa no primeiro ":" fora de aspas (CN="Silva, Ana":mailto:...). */
function splitProp(line: string): { name: string; params: Record<string, string>; value: string } | null {
  let q = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') q = !q
    else if (ch === ':' && !q) {
      const head = line.slice(0, i)
      const parts: string[] = []
      let cur = '', qq = false
      for (const c of head) {
        if (c === '"') { qq = !qq; continue }
        if (c === ';' && !qq) { parts.push(cur); cur = '' } else cur += c
      }
      parts.push(cur)
      const params: Record<string, string> = {}
      for (const p of parts.slice(1)) {
        const eq = p.indexOf('=')
        if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1)
      }
      return { name: parts[0].toUpperCase(), params, value: line.slice(i + 1) }
    }
  }
  return null
}

function party(p: { params: Record<string, string>; value: string }): IcsParty | null {
  const m = p.value.match(/mailto:(.+)$/i)
  const email = (m ? m[1] : p.value).trim().toLowerCase()
  if (!email.includes('@')) return null
  const name = p.params.CN?.trim()
  return { email, name: name && name.toLowerCase() !== email ? name : null, partstat: p.params.PARTSTAT?.toUpperCase() ?? null }
}

/** Hora "de parede" num fuso -> UTC ISO, sem banco de fusos próprio (usa o Intl do runtime). */
export function zonedToIso(y: number, mo: number, d: number, h: number, mi: number, s: number, tz: string): string | null {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s)
  try {
    const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    const parts = Object.fromEntries(fmt.formatToParts(new Date(guess)).map((x) => [x.type, x.value]))
    const asIfUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second)
    return new Date(guess - (asIfUtc - guess)).toISOString()
  } catch {
    return new Date(guess).toISOString() // fuso desconhecido: trata como UTC
  }
}

export function icsDate(value: string, params: Record<string, string>): string | null {
  const m = value.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/)
  if (!m) return null
  const [, y, mo, d, h, mi, s, z] = m
  if (!h) return new Date(Date.UTC(+y, +mo - 1, +d, 12)).toISOString() // dia inteiro
  if (z) return new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)).toISOString()
  return zonedToIso(+y, +mo, +d, +h, +mi, +s, params.TZID ?? 'UTC')
}

export function parseIcs(text: string): IcsCalendar {
  const lines: string[] = []
  for (const l of text.replace(/^﻿/, '').split(/\r\n|\n|\r/)) {
    if ((l.startsWith(' ') || l.startsWith('\t')) && lines.length) lines[lines.length - 1] += l.slice(1)
    else lines.push(l)
  }
  const cal: IcsCalendar = { name: null, events: [] }
  let ev: IcsEvent | null = null
  let depth = 0 // ignora VALARM e afins dentro do evento
  for (const line of lines) {
    const p = splitProp(line)
    if (!p) continue
    if (p.name === 'BEGIN') {
      if (p.value === 'VEVENT') { ev = { uid: null, recurrenceId: null, start: null, status: null, organizer: null, attendees: [] }; depth = 0 }
      else if (ev) depth++
      continue
    }
    if (p.name === 'END') {
      if (p.value === 'VEVENT' && ev) { cal.events.push(ev); ev = null }
      else if (ev) depth--
      continue
    }
    if (!ev) { if (p.name === 'X-WR-CALNAME') cal.name = p.value.trim(); continue }
    if (depth > 0) continue
    if (p.name === 'UID') ev.uid = p.value.trim()
    else if (p.name === 'RECURRENCE-ID') ev.recurrenceId = p.value.trim()
    else if (p.name === 'DTSTART') ev.start = icsDate(p.value, p.params)
    else if (p.name === 'STATUS') ev.status = p.value.trim().toUpperCase()
    else if (p.name === 'ORGANIZER') ev.organizer = party(p)
    else if (p.name === 'ATTENDEE') { const a = party(p); if (a) ev.attendees.push(a) }
  }
  return cal
}
