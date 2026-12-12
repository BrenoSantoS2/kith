import type { Interaction, Person, PersonInput } from './types'

export type Draft = {
  name: string
  linkedinUrl: string
  company: string
  role: string
  experience: string
  networkSize: string
  capitalAccess: string
  closeness: string
  sectors: string[]
  circles: string[]
  relationshipTypes: string[]
  notes: string
  nextContactAt: string
}

export function emptyDraft(): Draft {
  return {
    name: '', linkedinUrl: '', company: '', role: '', experience: '', networkSize: '', capitalAccess: '', closeness: '',
    sectors: [], circles: [], relationshipTypes: [], notes: '', nextContactAt: '',
  }
}

export function personToDraft(person: Person): Draft {
  return {
    name: person.name,
    linkedinUrl: person.linkedinUrl ?? '',
    company: person.company ?? '',
    role: person.role ?? '',
    experience: person.experience ?? '',
    networkSize: person.networkSize ?? '',
    capitalAccess: person.capitalAccess ?? '',
    closeness: person.closeness ?? '',
    sectors: person.sectors,
    circles: person.circles,
    relationshipTypes: person.relationshipTypes,
    notes: person.notes ?? '',
    nextContactAt: calendarDay(person.nextContactAt) ?? '',
  }
}

export function sameText(a: string, b: string): boolean {
  return fold(a) === fold(b)
}

export function toggleValue(values: string[], item: string): string[] {
  const next = item.trim()
  if (!next) return values
  return values.some((v) => sameText(v, next)) ? values.filter((v) => !sameText(v, next)) : [...values, next]
}

export function addValue(values: string[], item: string): string[] {
  const next = item.trim()
  if (!next || values.some((v) => sameText(v, next))) return values
  return [...values, next]
}

/** Só http(s). javascript:, data: e links relativos não viram âncora. */
export function safeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  try {
    const url = new URL(raw.trim())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.href
  } catch {
    return null
  }
}

export function linkLabel(href: string): string {
  const safe = safeHttpUrl(href)
  if (!safe) return href
  const url = new URL(safe)
  const path = url.pathname.replace(/\/$/, '')
  return `${url.host}${path}`
}

export function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (!year || !month || !day) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** Prefixo YYYY-MM-DD, sem converter fuso: meia-noite UTC viraria o dia anterior no Brasil. */
export function calendarDay(value: string | null | undefined): string | null {
  if (!value) return null
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value)
  return match && isCalendarDay(match[1]) ? match[1] : null
}

export function fmtDay(value: string | null | undefined): string | null {
  const day = calendarDay(value)
  if (!day) return value ? value : null
  const [year, month, date] = day.split('-')
  return `${date}/${month}/${year}`
}

export function todayISO(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

export function isDue(value: string | null | undefined, today = todayISO()): boolean {
  const day = calendarDay(value)
  return !!day && day <= today
}

export function parseId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null
  const id = Number(raw)
  return Number.isSafeInteger(id) ? id : null
}

export function peopleLabel(count: number): string {
  return count === 1 ? '1 pessoa' : `${count} pessoas`
}

export function sortPeople(people: Person[]): Person[] {
  return [...people].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }) || a.id - b.id)
}

export function sortInteractions(items: Interaction[]): Interaction[] {
  return [...items].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
}

export function matchesQuery(person: Person, query: string): boolean {
  const needle = fold(query.trim())
  if (!needle) return true
  const hay = [
    person.name, person.company, person.role, person.closeness, person.experience, person.networkSize, person.capitalAccess,
    ...person.sectors, ...person.circles, ...person.relationshipTypes,
  ]
  return hay.some((part) => part && fold(part).includes(needle))
}

export function draftToInput(draft: Draft): { ok: true; input: PersonInput } | { ok: false; error: string } {
  const name = draft.name.trim()
  if (!name) return { ok: false, error: 'O nome é obrigatório.' }
  const linkedin = draft.linkedinUrl.trim()
  const linkedinUrl = linkedin ? safeHttpUrl(linkedin) : null
  if (linkedin && !linkedinUrl) return { ok: false, error: 'O LinkedIn precisa ser um link http ou https.' }
  if (draft.nextContactAt && !isCalendarDay(draft.nextContactAt)) return { ok: false, error: 'O próximo contato precisa ser uma data.' }
  return {
    ok: true,
    input: {
      name,
      linkedinUrl,
      company: emptyToNull(draft.company),
      role: emptyToNull(draft.role),
      experience: emptyToNull(draft.experience),
      networkSize: emptyToNull(draft.networkSize),
      capitalAccess: emptyToNull(draft.capitalAccess),
      closeness: emptyToNull(draft.closeness),
      sectors: uniqueText(draft.sectors),
      circles: uniqueText(draft.circles),
      relationshipTypes: uniqueText(draft.relationshipTypes),
      notes: emptyToNull(draft.notes),
      nextContactAt: draft.nextContactAt || null,
    },
  }
}

export function interactionInput(date: string, note: string): { ok: true; body: { date: string; note: string } } | { ok: false; error: string } {
  const text = note.trim()
  if (!isCalendarDay(date)) return { ok: false, error: 'Escolha a data da conversa.' }
  if (!text) return { ok: false, error: 'Escreva o que aconteceu.' }
  return { ok: true, body: { date, note: text } }
}

function emptyToNull(value: string): string | null {
  const text = value.trim()
  return text || null
}

function uniqueText(values: string[]): string[] {
  const out: string[] = []
  for (const value of values) {
    const text = value.trim()
    if (text && !out.some((item) => sameText(item, text))) out.push(text)
  }
  return out
}

function fold(value: string): string {
  return value.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{M}/gu, '')
}

/** Setores e grupos que já aparecem nas fichas, na ordem em que surgem, sem repetir. */
export function knownTags(
  people: readonly Pick<Person, 'sectors' | 'circles'>[],
  /** grupos e setores criados no mapa, mesmo vazios */
  extra?: { sectors?: readonly string[]; circles?: readonly string[] },
): { sectors: string[]; circles: string[] } {
  const pick = (lists: readonly (readonly string[])[]) => {
    const out: string[] = []
    for (const list of lists) for (const v of list) if (v.trim() && !out.some((o) => sameText(o, v))) out.push(v.trim())
    return out
  }
  return { sectors: pick([...people.map((p) => p.sectors), extra?.sectors ?? []]), circles: pick([...people.map((p) => p.circles), extra?.circles ?? []]) }
}
