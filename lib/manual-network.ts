import type { Db } from './db'
import { requireSession, Unauthorized } from './session'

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
  id: number | string
  name: string
  linkedin_url: string | null
  company: string | null
  role: string | null
  experience: string | null
  network_size: string | null
  capital_access: string | null
  closeness: string | null
  sectors: unknown
  circles: unknown
  relationship_types: unknown
  notes: string | null
  next_contact_at: string | null
  last_contact_at: string | null
}

const PERSON_SELECT = `
  SELECT p.id, p.name, p.linkedin_url, p.company, p.role, p.experience,
         p.network_size, p.capital_access, p.closeness,
         p.sectors, p.circles, p.relationship_types,
         p.notes, to_char(p.next_contact_at, 'YYYY-MM-DD') AS next_contact_at,
         (SELECT to_char(MAX(i."date"), 'YYYY-MM-DD') FROM interaction i WHERE i.person_id = p.id) AS last_contact_at
  FROM person p
`

function tags(value: unknown): string[] {
  let parsed = value
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value) } catch { return [] }
  }
  return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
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
    sectors: tags(row.sectors),
    circles: tags(row.circles),
    relationshipTypes: tags(row.relationship_types),
    notes: row.notes ?? null,
    nextContactAt: row.next_contact_at ?? null,
    lastContactAt: row.last_contact_at ?? null,
  }
}

async function personRow(db: Db, id: number): Promise<PersonRow | undefined> {
  return (await db.query<PersonRow>(`${PERSON_SELECT} WHERE p.id = $1`, [id]))[0]
}

/** 23505 = unique_violation; a única coluna única além do id é o LinkedIn. */
function isLinkedinConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const e = error as { code?: unknown; message?: unknown; constraint_name?: unknown }
  return String(e.code ?? '') === '23505' && /linkedin/.test(`${e.constraint_name ?? ''} ${e.message ?? ''}`)
}

const LINKEDIN_TAKEN = 'já existe uma pessoa com esse LinkedIn'

async function assertLinkedinFree(db: Db, url: string | null, exceptId?: number) {
  if (!url) return
  const [found] = await db.query<{ id: number | string }>(`SELECT id FROM person WHERE linkedin_url = $1`, [url])
  if (found && Number(found.id) !== exceptId) throw new ManualNetworkError(LINKEDIN_TAKEN, 409)
}

type NewPerson = Required<Pick<Person, 'name' | 'linkedinUrl' | 'company' | 'role' | 'experience' | 'networkSize' | 'capitalAccess' | 'closeness' | 'sectors' | 'circles' | 'relationshipTypes' | 'notes' | 'nextContactAt'>>

async function insertPerson(db: Db, person: NewPerson): Promise<number> {
  try {
    const [row] = await db.query<{ id: number | string }>(`
      INSERT INTO person (
        name, linkedin_url, company, role, experience, network_size, capital_access, closeness,
        sectors, circles, relationship_types, notes, next_contact_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11::jsonb, $12, $13::date)
      RETURNING id
    `, [
      person.name, person.linkedinUrl, person.company, person.role, person.experience,
      person.networkSize, person.capitalAccess, person.closeness,
      JSON.stringify(person.sectors), JSON.stringify(person.circles), JSON.stringify(person.relationshipTypes),
      person.notes, person.nextContactAt,
    ])
    return Number(row.id)
  } catch (error) {
    if (isLinkedinConflict(error)) throw new ManualNetworkError(LINKEDIN_TAKEN, 409)
    throw error
  }
}

async function updateRow(db: Db, id: number, patch: PersonPatch) {
  const sets: string[] = []
  const params: Array<string | number | null> = []
  const set = (column: string, value: string | null, cast = '') => {
    params.push(value)
    sets.push(`${column} = $${params.length}${cast}`)
  }
  if ('name' in patch && patch.name) set('name', patch.name)
  if ('linkedinUrl' in patch) set('linkedin_url', patch.linkedinUrl ?? null)
  if ('company' in patch) set('company', patch.company ?? null)
  if ('role' in patch) set('role', patch.role ?? null)
  if ('experience' in patch) set('experience', patch.experience ?? null)
  if ('networkSize' in patch) set('network_size', patch.networkSize ?? null)
  if ('capitalAccess' in patch) set('capital_access', patch.capitalAccess ?? null)
  if ('closeness' in patch) set('closeness', patch.closeness ?? null)
  if ('sectors' in patch) set('sectors', JSON.stringify(patch.sectors ?? []), '::jsonb')
  if ('circles' in patch) set('circles', JSON.stringify(patch.circles ?? []), '::jsonb')
  if ('relationshipTypes' in patch) set('relationship_types', JSON.stringify(patch.relationshipTypes ?? []), '::jsonb')
  if ('notes' in patch) set('notes', patch.notes ?? null)
  if ('nextContactAt' in patch) set('next_contact_at', patch.nextContactAt ?? null, '::date')
  sets.push('updated_at = now()')
  params.push(id)
  try {
    await db.query(`UPDATE person SET ${sets.join(', ')} WHERE id = $${params.length}`, params)
  } catch (error) {
    if (isLinkedinConflict(error)) throw new ManualNetworkError(LINKEDIN_TAKEN, 409)
    throw error
  }
}

export async function listPeople(db: Db): Promise<Person[]> {
  const rows = await db.query<PersonRow>(`${PERSON_SELECT} ORDER BY lower(p.name), p.id`)
  return rows.map(personFromRow)
}

export async function getPerson(db: Db, id: number): Promise<Person | null> {
  const row = await personRow(db, id)
  return row ? personFromRow(row) : null
}

export async function createPerson(db: Db, input: unknown): Promise<Person> {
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
  await assertLinkedinFree(db, person.linkedinUrl)
  const saved = await personRow(db, await insertPerson(db, person))
  if (!saved) throw new Error('pessoa não gravada')
  return personFromRow(saved)
}

export async function updatePerson(db: Db, id: number, input: unknown): Promise<Person> {
  const patch = parsePerson(input, 'patch')
  const current = await personRow(db, id)
  if (!current) throw new ManualNetworkError('pessoa não encontrada', 404)
  if (Object.keys(patch).length === 0) return personFromRow(current)
  if ('linkedinUrl' in patch) await assertLinkedinFree(db, patch.linkedinUrl ?? null, id)
  await updateRow(db, id, patch)
  const saved = await personRow(db, id)
  if (!saved) throw new Error('pessoa não gravada')
  return personFromRow(saved)
}

export async function listInteractions(db: Db, personId: number): Promise<Interaction[]> {
  if (!(await personRow(db, personId))) throw new ManualNetworkError('pessoa não encontrada', 404)
  const rows = await db.query<{ id: number | string; date: string; note: string }>(`
    SELECT id, to_char("date", 'YYYY-MM-DD') AS date, note
    FROM interaction
    WHERE person_id = $1
    ORDER BY "date" DESC, id DESC
  `, [personId])
  return rows.map((row) => ({ id: Number(row.id), date: row.date, note: row.note }))
}

export async function addInteraction(db: Db, personId: number, input: unknown): Promise<Interaction> {
  const parsed = parseInteraction(input)
  if (!(await db.query(`SELECT 1 FROM person WHERE id = $1`, [personId])).length) {
    throw new ManualNetworkError('pessoa não encontrada', 404)
  }
  const [row] = await db.query<{ id: number | string }>(
    `INSERT INTO interaction (person_id, "date", note) VALUES ($1, $2::date, $3) RETURNING id`,
    [personId, parsed.date, parsed.note],
  )
  return { id: Number(row.id), date: parsed.date, note: parsed.note }
}

// ── Grupos e setores avulsos ─────────────────────────────────────────────────
// Um grupo ou setor existe no mapa quando alguém o tem na ficha, ou quando você o criou aqui (pode estar vazio).

export type TagKind = 'circle' | 'sector'
export type Tags = { circles: string[]; sectors: string[] }

const foldTag = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

function parseTag(input: unknown): { kind: TagKind; name: string } {
  const body = asObject(input)
  if (body.kind !== 'circle' && body.kind !== 'sector') throw new ManualNetworkError('informe se é grupo ou setor', 400)
  if (typeof body.name !== 'string') throw new ManualNetworkError('informe o nome', 400)
  const name = body.name.trim()
  if (!name) throw new ManualNetworkError('informe o nome', 400)
  if (name.length > MANUAL_NETWORK_LIMITS.tag) throw new ManualNetworkError(`o nome aceita no máximo ${MANUAL_NETWORK_LIMITS.tag} caracteres`, 400)
  return { kind: body.kind, name }
}

export async function listTags(db: Db): Promise<Tags> {
  const rows = await db.query<{ kind: TagKind; name: string }>(`SELECT kind, name FROM tag ORDER BY lower(name), id`)
  return { circles: rows.filter((r) => r.kind === 'circle').map((r) => r.name), sectors: rows.filter((r) => r.kind === 'sector').map((r) => r.name) }
}

/** Cria o grupo/setor. Se já existe (avulso ou numa ficha, sem ligar pra acento e maiúscula), devolve o que já existe. */
export async function createTag(db: Db, input: unknown): Promise<{ kind: TagKind; name: string; created: boolean }> {
  const { kind, name } = parseTag(input)
  const wanted = foldTag(name)
  const people = await listPeople(db)
  for (const p of people) {
    const existing = (kind === 'circle' ? p.circles : p.sectors).find((v) => foldTag(v) === wanted)
    if (existing) return { kind, name: existing, created: false }
  }
  const stored = (await listTags(db))[kind === 'circle' ? 'circles' : 'sectors'].find((v) => foldTag(v) === wanted)
  if (stored) return { kind, name: stored, created: false }
  await db.query(`INSERT INTO tag (kind, name) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [kind, name])
  return { kind, name, created: true }
}

/** Remove um grupo/setor avulso que não tem ninguém. Quem está numa ficha só sai editando a ficha. */
export async function deleteTag(db: Db, input: unknown): Promise<void> {
  const { kind, name } = parseTag(input)
  const wanted = foldTag(name)
  const people = await listPeople(db)
  if (people.some((p) => (kind === 'circle' ? p.circles : p.sectors).some((v) => foldTag(v) === wanted))) {
    throw new ManualNetworkError('tem gente nesse grupo; tire das fichas antes de remover', 409)
  }
  const rows = await db.query<{ id: number | string; name: string }>(`SELECT id, name FROM tag WHERE kind = $1`, [kind])
  for (const row of rows) if (foldTag(row.name) === wanted) await db.query(`DELETE FROM tag WHERE id = $1`, [row.id])
}

/** Tudo da rede, para o backup em JSON. */
export async function exportNetwork(db: Db) {
  const people = await listPeople(db)
  const tags = await listTags(db)
  const interactions = await db.query<{ person_id: number | string; date: string; note: string }>(
    `SELECT person_id, to_char("date", 'YYYY-MM-DD') AS date, note FROM interaction ORDER BY person_id, "date", id`,
  )
  const byPerson = new Map<number, { date: string; note: string }[]>()
  for (const i of interactions) {
    const id = Number(i.person_id)
    byPerson.set(id, [...(byPerson.get(id) ?? []), { date: i.date, note: i.note }])
  }
  return { version: 1, exportedAt: new Date().toISOString(), tags, people: people.map((p) => ({ ...p, interactions: byPerson.get(p.id) ?? [] })) }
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

/** Toda rota de /api/network passa por aqui: confere a sessão e traduz os erros de validação. */
export async function runManualNetwork(fn: () => Response | Promise<Response>): Promise<Response> {
  try {
    await requireSession()
    return await fn()
  } catch (error) {
    if (error instanceof ManualNetworkError || error instanceof Unauthorized) return Response.json({ error: error.message }, { status: error.status })
    throw error
  }
}
