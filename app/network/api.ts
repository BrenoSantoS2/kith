import type { Interaction, Person, PersonInput } from './types'

// Cliente do contrato /api/network. Não abre o banco e não chama o LinkedIn.

export class ApiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ApiError'
  }
}

export function messageOf(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Não deu pra falar com o servidor.'
}

export async function listPeople(signal?: AbortSignal): Promise<Person[]> {
  const body = await request('/api/network/people', { signal })
  if (!body || typeof body !== 'object' || !Array.isArray((body as { people?: unknown }).people)) {
    throw new ApiError('Resposta inesperada da rede.')
  }
  return (body as { people: unknown[] }).people.map((item) => {
    const person = parsePerson(item)
    if (!person) throw new ApiError('Resposta inesperada da rede.')
    return person
  })
}

export async function createPerson(input: PersonInput): Promise<Person> {
  if (!input.name?.trim()) throw new ApiError('O nome é obrigatório.')
  return takePerson(await request('/api/network/people', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  }))
}

export type Tags = { circles: string[]; sectors: string[] }
export type TagKind = 'circle' | 'sector'

/** Grupos e setores criados direto no mapa (inclusive vazios). */
export async function listTags(signal?: AbortSignal): Promise<Tags> {
  const body = await request('/api/network/tags', { signal })
  const row = (body ?? {}) as { circles?: unknown; sectors?: unknown }
  return { circles: readList(row.circles) ?? [], sectors: readList(row.sectors) ?? [] }
}

export async function createTag(kind: TagKind, name: string): Promise<{ kind: TagKind; name: string; created: boolean }> {
  if (!name.trim()) throw new ApiError('Dê um nome.')
  const body = await request('/api/network/tags', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, name }),
  })
  const tag = (body as { tag?: { name?: unknown; created?: unknown } } | null)?.tag
  if (!tag || typeof tag.name !== 'string') throw new ApiError('Resposta inesperada da rede.')
  return { kind, name: tag.name, created: tag.created === true }
}

export async function deleteTag(kind: TagKind, name: string): Promise<void> {
  await request('/api/network/tags', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, name }),
  })
}

export async function updatePerson(id: number, input: Partial<PersonInput>): Promise<Person> {
  return takePerson(await request(`/api/network/people/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  }))
}

export async function listInteractions(id: number, signal?: AbortSignal): Promise<Interaction[]> {
  const body = await request(`/api/network/people/${id}/interactions`, { signal })
  if (!body || typeof body !== 'object' || !Array.isArray((body as { interactions?: unknown }).interactions)) {
    throw new ApiError('Resposta inesperada da rede.')
  }
  return (body as { interactions: unknown[] }).interactions.map((item) => {
    const interaction = parseInteraction(item)
    if (!interaction) throw new ApiError('Resposta inesperada da rede.')
    return interaction
  })
}

export async function addInteraction(id: number, entry: { date: string; note: string }): Promise<Interaction> {
  const body = await request(`/api/network/people/${id}/interactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: entry.date, note: entry.note }),
  })
  if (!body || typeof body !== 'object' || !('interaction' in body)) throw new ApiError('Resposta inesperada da rede.')
  const interaction = parseInteraction((body as { interaction: unknown }).interaction)
  if (!interaction) throw new ApiError('Resposta inesperada da rede.')
  return interaction
}

export function parsePerson(value: unknown): Person | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  if (typeof row.id !== 'number' || !Number.isSafeInteger(row.id) || typeof row.name !== 'string') return null
  const linkedinUrl = readString(row.linkedinUrl)
  const company = readString(row.company)
  const role = readString(row.role)
  const experience = readString(row.experience)
  const networkSize = readString(row.networkSize)
  const capitalAccess = readString(row.capitalAccess)
  const closeness = readString(row.closeness)
  const notes = readString(row.notes)
  const nextContactAt = readString(row.nextContactAt)
  const lastContactAt = readString(row.lastContactAt)
  const sectors = readList(row.sectors)
  const circles = readList(row.circles)
  const relationshipTypes = readList(row.relationshipTypes)
  if (
    linkedinUrl === undefined || company === undefined || role === undefined || experience === undefined
    || networkSize === undefined || capitalAccess === undefined || closeness === undefined || notes === undefined
    || nextContactAt === undefined || lastContactAt === undefined || !sectors || !circles || !relationshipTypes
  ) return null
  return {
    id: row.id, name: row.name, linkedinUrl, company, role, experience, networkSize, capitalAccess, closeness,
    sectors, circles, relationshipTypes, notes, nextContactAt, lastContactAt,
  }
}

export function parseInteraction(value: unknown): Interaction | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  if (typeof row.id !== 'number' || !Number.isSafeInteger(row.id)) return null
  if (typeof row.date !== 'string' || typeof row.note !== 'string') return null
  return { id: row.id, date: row.date, note: row.note }
}

async function request(url: string, init?: RequestInit): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url, { cache: 'no-store', ...init })
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err
    throw new ApiError('Não deu pra falar com o servidor.')
  }
  const body = await readJson(response)
  if (!response.ok) throw new ApiError(errorText(body))
  return body
}

function takePerson(body: unknown): Person {
  if (!body || typeof body !== 'object' || !('person' in body)) throw new ApiError('Resposta inesperada da rede.')
  const person = parsePerson((body as { person: unknown }).person)
  if (!person) throw new ApiError('Resposta inesperada da rede.')
  return person
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return null
  try { return JSON.parse(text) } catch { return null }
}

function errorText(body: unknown): string {
  if (body && typeof body === 'object' && 'error' in body && typeof (body as { error: unknown }).error === 'string') {
    const message = (body as { error: string }).error.trim()
    if (message) return message
  }
  return 'Não deu pra concluir.'
}

function readString(value: unknown): string | null | undefined {
  if (value == null) return null
  return typeof value === 'string' ? value : undefined
}

function readList(value: unknown): string[] | null {
  if (value == null) return []
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) return null
  return value
}
