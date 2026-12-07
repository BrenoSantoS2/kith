import type { DB } from '../db'

// Rede curada à mão, separada dos contatos importados.
// A URL do LinkedIn só é normalizada e conferida no processo: nenhum fetch.

export const MANUAL_NETWORK_LIMITS = {
  name: 200,
  /** empresa, cargo, tamanho da rede, acesso a capital e proximidade */
  short: 200,
  experience: 4000,
  notes: 8000,
  tag: 80,
  tags: 40,
  interactionNote: 4000,
  linkedinSlug: 100,
  linkedinUrl: 2048,
} as const

export type PersonInput = {
  name?: string
  linkedinUrl?: string | null
  company?: string | null
  role?: string | null
  experience?: string | null
  networkSize?: string | null
  capitalAccess?: string | null
  closeness?: string | null
  sectors?: string[]
  circles?: string[]
  relationshipTypes?: string[]
  notes?: string | null
  nextContactAt?: string | null
}

export type Person = {
  id: number
  name: string
  linkedinUrl: string | null
  company: string | null
  role: string | null
  experience: string | null
  networkSize: string | null
  capitalAccess: string | null
  closeness: string | null
  sectors: string[]
  circles: string[]
  relationshipTypes: string[]
  notes: string | null
  nextContactAt: string | null
  /** Data manual mais recente (AAAA-MM-DD), ou null se ainda não houve anotação. */
  lastContactAt: string | null
}

export type Interaction = {
  id: number
  date: string
  note: string
}

export class ManualNetworkError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'ManualNetworkError'
    this.status = status
  }
}

const SLUG = /^[\p{L}\p{N}_-]+$/u

function isLinkedinHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^www\./, '')
  return host === 'linkedin.com' || /^[a-z]{2}\.linkedin\.com$/.test(host)
}

/** Forma canônica `https://www.linkedin.com/in/{slug}`. null se não for um perfil /in/. */
export function normalizeLinkedinProfileUrl(input: string): string | null {
  if (input.length > MANUAL_NETWORK_LIMITS.linkedinUrl) return null
  let raw = input.trim()
  if (!raw) return null
  if (raw.startsWith('//')) raw = `https:${raw}`
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = `https://${raw.replace(/^\/+/, '')}`

  let url: URL
  try { url = new URL(raw) } catch { return null }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username || url.password || url.port) return null
  if (!isLinkedinHost(url.hostname)) return null

  let pathname: string
  try { pathname = decodeURIComponent(url.pathname).normalize('NFC') } catch { return null }
  const parts = pathname.split('/').filter((part) => part.length > 0)
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'in') return null
  const slug = parts[1].normalize('NFC').toLowerCase().normalize('NFC')
  if (slug.length < 1 || slug.length > MANUAL_NETWORK_LIMITS.linkedinSlug) return null
  if (!SLUG.test(slug)) return null
  return `https://www.linkedin.com/in/${slug}`
}

function isIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  // Date.UTC mapeia ano 0–99 para 1900–1999; comparar com `year` rejeita isso.
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function asObject(input: unknown): Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new ManualNetworkError('JSON inválido', 400)
  }
  return input as Record<string, unknown>
}

function parseName(value: unknown): string {
  if (typeof value !== 'string') throw new ManualNetworkError(value == null ? 'informe o nome' : 'nome inválido', 400)
  const name = value.trim()
  if (!name) throw new ManualNetworkError('informe o nome', 400)
  if (name.length > MANUAL_NETWORK_LIMITS.name) {
    throw new ManualNetworkError(`nome aceita no máximo ${MANUAL_NETWORK_LIMITS.name} caracteres`, 400)
  }
  return name
}

function parseOptionalText(value: unknown, max: number, invalid: string, tooLong: string): string | null {
  if (value == null) return null
  if (typeof value !== 'string') throw new ManualNetworkError(invalid, 400)
  const text = value.trim()
  if (!text) return null
  if (text.length > max) throw new ManualNetworkError(tooLong, 400)
  return text
}

function parseOptionalDate(value: unknown, invalid: string): string | null {
  if (value == null) return null
  if (typeof value !== 'string') throw new ManualNetworkError(invalid, 400)
  const text = value.trim()
  if (!text) return null
  if (!isIsoDate(text)) throw new ManualNetworkError(invalid, 400)
  return text
}

function parseLinkedin(value: unknown): string | null {
  if (value == null) return null
  if (typeof value !== 'string') throw new ManualNetworkError('URL do LinkedIn inválida', 400)
  if (!value.trim()) return null
  const url = normalizeLinkedinProfileUrl(value)
  if (!url) throw new ManualNetworkError('URL do LinkedIn inválida: use um perfil https://www.linkedin.com/in/…', 400)
  return url
}

function parseTags(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) throw new ManualNetworkError(`${label} deve ser uma lista`, 400)
  if (value.length > MANUAL_NETWORK_LIMITS.tags) {
    throw new ManualNetworkError(`no máximo ${MANUAL_NETWORK_LIMITS.tags} itens em ${label}`, 400)
  }
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string') throw new ManualNetworkError(`${label} deve conter só texto`, 400)
    const text = item.trim()
    if (!text) continue
    if (text.length > MANUAL_NETWORK_LIMITS.tag) {
      throw new ManualNetworkError(`no máximo ${MANUAL_NETWORK_LIMITS.tag} caracteres em cada item de ${label}`, 400)
    }
    const key = text.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(text)
  }
  return out
}

type PersonPatch = {
  name?: string
  linkedinUrl?: string | null
  company?: string | null
  role?: string | null
  experience?: string | null
  networkSize?: string | null
  capitalAccess?: string | null
  closeness?: string | null
  sectors?: string[]
  circles?: string[]
  relationshipTypes?: string[]
  notes?: string | null
  nextContactAt?: string | null
}

const SHORT = MANUAL_NETWORK_LIMITS.short

function parsePerson(input: unknown, mode: 'create' | 'patch'): PersonPatch {
  const src = asObject(input)
  const out: PersonPatch = {}
  if (mode === 'create' || 'name' in src) out.name = parseName(src.name)
  if ('linkedinUrl' in src) out.linkedinUrl = parseLinkedin(src.linkedinUrl)
  if ('company' in src) out.company = parseOptionalText(src.company, SHORT, 'empresa inválida', `empresa aceita no máximo ${SHORT} caracteres`)
  if ('role' in src) out.role = parseOptionalText(src.role, SHORT, 'cargo inválido', `cargo aceita no máximo ${SHORT} caracteres`)
  if ('experience' in src) {
    out.experience = parseOptionalText(src.experience, MANUAL_NETWORK_LIMITS.experience, 'experiência inválida', `experiência aceita no máximo ${MANUAL_NETWORK_LIMITS.experience} caracteres`)
  }
  if ('networkSize' in src) out.networkSize = parseOptionalText(src.networkSize, SHORT, 'tamanho da rede inválido', `tamanho da rede aceita no máximo ${SHORT} caracteres`)
  if ('capitalAccess' in src) out.capitalAccess = parseOptionalText(src.capitalAccess, SHORT, 'acesso a capital inválido', `acesso a capital aceita no máximo ${SHORT} caracteres`)
  if ('closeness' in src) out.closeness = parseOptionalText(src.closeness, SHORT, 'proximidade inválida', `proximidade aceita no máximo ${SHORT} caracteres`)
  if ('sectors' in src) out.sectors = parseTags(src.sectors, 'setores')
  if ('circles' in src) out.circles = parseTags(src.circles, 'círculos')
  if ('relationshipTypes' in src) out.relationshipTypes = parseTags(src.relationshipTypes, 'tipos de relação')
  if ('notes' in src) out.notes = parseOptionalText(src.notes, MANUAL_NETWORK_LIMITS.notes, 'notas inválidas', `notas aceitam no máximo ${MANUAL_NETWORK_LIMITS.notes} caracteres`)
  if ('nextContactAt' in src) out.nextContactAt = parseOptionalDate(src.nextContactAt, 'próximo contato inválido (use AAAA-MM-DD)')
  return out
}

function parseInteraction(input: unknown): { date: string; note: string } {
  const src = asObject(input)
  if (!('date' in src) || src.date == null || (typeof src.date === 'string' && !src.date.trim())) {
    throw new ManualNetworkError('informe a data', 400)
  }
  if (typeof src.date !== 'string' || !isIsoDate(src.date.trim())) {
    throw new ManualNetworkError('data inválida (use AAAA-MM-DD)', 400)
  }
  if (!('note' in src) || src.note == null || (typeof src.note === 'string' && !src.note.trim())) {
    throw new ManualNetworkError('informe a nota', 400)
  }
  if (typeof src.note !== 'string') throw new ManualNetworkError('nota inválida', 400)
  const note = src.note.trim()
  if (note.length > MANUAL_NETWORK_LIMITS.interactionNote) {
    throw new ManualNetworkError(`nota aceita no máximo ${MANUAL_NETWORK_LIMITS.interactionNote} caracteres`, 400)
  }
  return { date: src.date.trim(), note }
}

type PersonRow = {
  id: number
  name: string
  linkedin_url: string | null
  company: string | null
  role: string | null
  experience: string | null
  network_size: string | null
  capital_access: string | null
  closeness: string | null
  sectors_json: string
  circles_json: string
  relationship_types_json: string
  notes: string | null
  next_contact_at: string | null
  last_contact_at: string | null
}

const PERSON_SELECT = `
  SELECT p.id, p.name, p.linkedin_url, p.company, p.role, p.experience,
         p.network_size, p.capital_access, p.closeness,
         p.sectors_json, p.circles_json, p.relationship_types_json,
         p.notes, p.next_contact_at,
         (SELECT MAX(i."date") FROM manual_network_interaction i WHERE i.person_id = p.id) AS last_contact_at
  FROM manual_network_person p
`

function tagsFromJson(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is string => typeof item === 'string')
  } catch {
    return []
  }
}

function personFromRow(row: PersonRow): Person {
  return {
    id: Number(row.id),
    name: row.name,
    linkedinUrl: row.linkedin_url ?? null,
    company: row.company ?? null,
    role: row.role ?? null,
    experience: row.experience ?? null,
    networkSize: row.network_size ?? null,
    capitalAccess: row.capital_access ?? null,
    closeness: row.closeness ?? null,
    sectors: tagsFromJson(row.sectors_json),
    circles: tagsFromJson(row.circles_json),
    relationshipTypes: tagsFromJson(row.relationship_types_json),
    notes: row.notes ?? null,
    nextContactAt: row.next_contact_at ?? null,
    lastContactAt: row.last_contact_at ?? null,
  }
}

function personRow(db: DB, id: number): PersonRow | undefined {
  return db.prepare(`${PERSON_SELECT} WHERE p.id = ?`).get(id) as PersonRow | undefined
}

function isLinkedinConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const code = String((error as { code?: unknown }).code ?? '')
  const message = String((error as { message?: unknown }).message ?? '')
  return code.startsWith('SQLITE_CONSTRAINT') && message.includes('linkedin_url')
}

function assertLinkedinFree(db: DB, url: string | null, exceptId?: number) {
  if (!url) return
  const found = db.prepare(`SELECT id FROM manual_network_person WHERE linkedin_url = ?`).get(url) as { id: number } | undefined
  if (found && found.id !== exceptId) throw new ManualNetworkError('já existe uma pessoa com esse LinkedIn', 409)
}

type NewPerson = Required<Pick<Person, 'name' | 'linkedinUrl' | 'company' | 'role' | 'experience' | 'networkSize' | 'capitalAccess' | 'closeness' | 'sectors' | 'circles' | 'relationshipTypes' | 'notes' | 'nextContactAt'>>

function insertPerson(db: DB, person: NewPerson): number {
  const now = new Date().toISOString()
  try {
    const info = db.prepare(`
      INSERT INTO manual_network_person (
        name, linkedin_url, company, role, experience, network_size, capital_access, closeness,
        sectors_json, circles_json, relationship_types_json, notes, next_contact_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      person.name, person.linkedinUrl, person.company, person.role, person.experience,
      person.networkSize, person.capitalAccess, person.closeness,
      JSON.stringify(person.sectors), JSON.stringify(person.circles), JSON.stringify(person.relationshipTypes),
      person.notes, person.nextContactAt, now, now,
    )
    return Number(info.lastInsertRowid)
  } catch (error) {
    if (isLinkedinConflict(error)) throw new ManualNetworkError('já existe uma pessoa com esse LinkedIn', 409)
    throw error
  }
}

function updateRow(db: DB, id: number, patch: PersonPatch) {
  const sets: string[] = []
  const params: Array<string | number | null> = []
  const set = (column: string, value: string | null) => {
    sets.push(`${column} = ?`)
    params.push(value)
  }
  if ('name' in patch && patch.name) set('name', patch.name)
  if ('linkedinUrl' in patch) set('linkedin_url', patch.linkedinUrl ?? null)
  if ('company' in patch) set('company', patch.company ?? null)
  if ('role' in patch) set('role', patch.role ?? null)
  if ('experience' in patch) set('experience', patch.experience ?? null)
  if ('networkSize' in patch) set('network_size', patch.networkSize ?? null)
  if ('capitalAccess' in patch) set('capital_access', patch.capitalAccess ?? null)
  if ('closeness' in patch) set('closeness', patch.closeness ?? null)
  if ('sectors' in patch) set('sectors_json', JSON.stringify(patch.sectors ?? []))
  if ('circles' in patch) set('circles_json', JSON.stringify(patch.circles ?? []))
  if ('relationshipTypes' in patch) set('relationship_types_json', JSON.stringify(patch.relationshipTypes ?? []))
  if ('notes' in patch) set('notes', patch.notes ?? null)
  if ('nextContactAt' in patch) set('next_contact_at', patch.nextContactAt ?? null)
  set('updated_at', new Date().toISOString())
  params.push(id)
  try {
    db.prepare(`UPDATE manual_network_person SET ${sets.join(', ')} WHERE id = ?`).run(...params)
  } catch (error) {
    if (isLinkedinConflict(error)) throw new ManualNetworkError('já existe uma pessoa com esse LinkedIn', 409)
    throw error
  }
}

export function listPeople(db: DB): Person[] {
  const rows = db.prepare(`${PERSON_SELECT} ORDER BY p.name COLLATE NOCASE, p.id`).all() as PersonRow[]
  return rows.map(personFromRow)
}

export function createPerson(db: DB, input: unknown): Person {
  const patch = parsePerson(input, 'create')
  if (!patch.name) throw new ManualNetworkError('informe o nome', 400)
  const person: NewPerson = {
    name: patch.name,
    linkedinUrl: patch.linkedinUrl ?? null,
    company: patch.company ?? null,
    role: patch.role ?? null,
    experience: patch.experience ?? null,
    networkSize: patch.networkSize ?? null,
    capitalAccess: patch.capitalAccess ?? null,
    closeness: patch.closeness ?? null,
    sectors: patch.sectors ?? [],
    circles: patch.circles ?? [],
    relationshipTypes: patch.relationshipTypes ?? [],
    notes: patch.notes ?? null,
    nextContactAt: patch.nextContactAt ?? null,
  }
  assertLinkedinFree(db, person.linkedinUrl)
  const id = insertPerson(db, person)
  const saved = personRow(db, id)
  if (!saved) throw new Error('pessoa não gravada')
  return personFromRow(saved)
}

export function updatePerson(db: DB, id: number, input: unknown): Person {
  const patch = parsePerson(input, 'patch')
  const current = personRow(db, id)
  if (!current) throw new ManualNetworkError('pessoa não encontrada', 404)
  if (Object.keys(patch).length === 0) return personFromRow(current)
  if ('linkedinUrl' in patch) assertLinkedinFree(db, patch.linkedinUrl ?? null, id)
  updateRow(db, id, patch)
  const saved = personRow(db, id)
  if (!saved) throw new Error('pessoa não gravada')
  return personFromRow(saved)
}

export function listInteractions(db: DB, personId: number): Interaction[] {
  if (!personRow(db, personId)) throw new ManualNetworkError('pessoa não encontrada', 404)
  const rows = db.prepare(`
    SELECT id, "date" AS date, note
    FROM manual_network_interaction
    WHERE person_id = ?
    ORDER BY "date" DESC, id DESC
  `).all(personId) as Interaction[]
  return rows.map((row) => ({ id: Number(row.id), date: row.date, note: row.note }))
}

export function addInteraction(db: DB, personId: number, input: unknown): Interaction {
  const parsed = parseInteraction(input)
  if (!db.prepare(`SELECT 1 FROM manual_network_person WHERE id = ?`).get(personId)) {
    throw new ManualNetworkError('pessoa não encontrada', 404)
  }
  const info = db.prepare(`
    INSERT INTO manual_network_interaction (person_id, "date", note, created_at) VALUES (?, ?, ?, ?)
  `).run(personId, parsed.date, parsed.note, new Date().toISOString())
  return { id: Number(info.lastInsertRowid), date: parsed.date, note: parsed.note }
}

export function parsePersonId(raw: string): number {
  if (!/^[1-9]\d*$/.test(raw)) throw new ManualNetworkError('id inválido', 400)
  const id = Number(raw)
  if (!Number.isSafeInteger(id)) throw new ManualNetworkError('id inválido', 400)
  return id
}

export async function readJsonObject(req: Request): Promise<Record<string, unknown>> {
  let body: unknown
  try { body = await req.json() } catch { throw new ManualNetworkError('JSON inválido', 400) }
  return asObject(body)
}

export async function runManualNetwork(fn: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await fn()
  } catch (error) {
    if (error instanceof ManualNetworkError) return Response.json({ error: error.message }, { status: error.status })
    throw error
  }
}
