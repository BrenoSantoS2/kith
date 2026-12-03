import type { Meeting, Party } from '../../importers/granola/parse'

// Fireflies e Fathom pela chave de API que a pessoa cola no Kith (fica só no banco local). O app chama as APIs
// direto do computador: nenhum servidor do Kith no meio.
// Fireflies: GraphQL em api.fireflies.ai (Authorization: Bearer <chave>), docs.fireflies.ai.
// Fathom: REST em api.fathom.ai/external/v1 (X-Api-Key: <chave>), developers.fathom.ai.

export type KeySource = 'fireflies' | 'fathom'
export const KEY_SOURCES: KeySource[] = ['fireflies', 'fathom']
export const LABEL: Record<KeySource, string> = { fireflies: 'Fireflies', fathom: 'Fathom' }

export class ProviderError extends Error {
  constructor(message: string, public code: 'bad_key' | 'rate_limited' | 'failed' = 'failed') { super(message) }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const party = (email: unknown, name: unknown): Party | null => {
  const e = typeof email === 'string' ? email.trim().toLowerCase() : ''
  if (!EMAIL.test(e)) return null
  const n = typeof name === 'string' ? name.trim() : ''
  return { email: e, name: n && !n.includes('@') ? n : null }
}
const dedupe = (ps: (Party | null)[]) => {
  const out = new Map<string, Party>()
  for (const p of ps) if (p) { const prev = out.get(p.email); if (!prev) out.set(p.email, p); else if (!prev.name && p.name) prev.name = p.name }
  return [...out.values()]
}
const iso = (v: unknown) => {
  const t = typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN
  return Number.isNaN(t) ? null : new Date(t).toISOString()
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** fetch com a espera que o servidor pedir quando bate no limite (429), umas poucas vezes. */
async function call(url: string, init: RequestInit, name: string): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) }).catch(() => null)
    if (!res) throw new ProviderError(`sem resposta do ${name}: confira a internet e tente de novo`)
    if (res.status === 401 || res.status === 403) throw new ProviderError(`o ${name} recusou a chave: confira se colou a chave de API certa`, 'bad_key')
    if (res.status === 429) {
      if (attempt >= 4) throw new ProviderError(`o ${name} pediu pra esperar (limite de uso do plano). Tente de novo daqui a pouco.`, 'rate_limited')
      const wait = Number(res.headers.get('retry-after'))
      await sleep(Math.min(Number.isFinite(wait) && wait >= 0 ? wait : 15, 60) * 1000)
      continue
    }
    const body = await res.json().catch(() => null)
    if (!res.ok) throw new ProviderError(`o ${name} deu erro (HTTP ${res.status})`)
    return body
  }
}

// ── Fireflies ──────────────────────────────────────────────────────────────

type FfTranscript = {
  id: string; title?: string | null; date?: number | null; dateString?: string | null; organizer_email?: string | null
  participants?: string[] | null; transcript_url?: string | null
  meeting_attendees?: { displayName?: string | null; email?: string | null; name?: string | null }[] | null
  summary?: { overview?: string | null; short_summary?: string | null; action_items?: string | null } | null
}

async function ff(key: string, query: string, variables: Record<string, unknown> = {}) {
  const body = (await call('https://api.fireflies.ai/graphql', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ query, variables }),
  }, 'Fireflies')) as { data?: Record<string, unknown>; errors?: { message?: string; extensions?: { code?: string } }[] } | null
  const err = body?.errors?.[0]
  if (err && !body?.data) {
    if (/auth|api key|unauthor|forbidden/i.test(`${err.message} ${err.extensions?.code}`)) throw new ProviderError('o Fireflies recusou a chave: confira se colou a chave de API certa', 'bad_key')
    if (/too many|rate/i.test(err.message ?? '')) throw new ProviderError('o Fireflies pediu pra esperar (limite de uso do plano). Tente de novo daqui a pouco.', 'rate_limited')
    throw new ProviderError(`o Fireflies deu erro: ${err.message ?? 'desconhecido'}`)
  }
  return body?.data ?? {}
}

const FF_FIELDS = 'id title date dateString organizer_email participants transcript_url meeting_attendees { displayName email name }'

export function meetingFromFireflies(t: FfTranscript): Meeting | null {
  const at = iso(t.date ?? null) ?? iso(t.dateString ?? null)
  if (!t.id || !at) return null
  // participants às vezes vem como "a@x.com, b@y.com" num item só
  const loose = (t.participants ?? []).flatMap((p) => String(p).split(/[,;\s]+/)).map((e) => party(e, null))
  const attendees = (t.meeting_attendees ?? []).map((a) => party(a.email, a.displayName || a.name))
  return {
    id: t.id, title: t.title?.trim() || null, at, url: t.transcript_url ?? null,
    participants: dedupe([party(t.organizer_email, null), ...attendees, ...loose]), total: null, headers: [],
    summary: t.summary ? [t.summary.overview || t.summary.short_summary, t.summary.action_items ? `Próximos passos:\n${t.summary.action_items}` : null].filter(Boolean).join('\n\n') || null : null,
  }
}

async function firefliesMeetings(key: string, since: string | null): Promise<{ userEmail: string | null; meetings: Meeting[] }> {
  let userEmail: string | null = null
  try { userEmail = ((await ff(key, 'query { user { email } }')).user as { email?: string } | null)?.email?.toLowerCase() ?? null } catch (e) { if ((e as ProviderError).code === 'bad_key') throw e }
  const meetings: Meeting[] = []
  for (let skip = 0; skip < 20_000; skip += 50) {
    const data = await ff(key, `query($fromDate: DateTime, $limit: Int, $skip: Int) { transcripts(fromDate: $fromDate, limit: $limit, skip: $skip) { ${FF_FIELDS} } }`, { fromDate: since, limit: 50, skip })
    const page = (data.transcripts as FfTranscript[] | null) ?? []
    for (const t of page) { const m = meetingFromFireflies(t); if (m) meetings.push(m) }
    if (page.length < 50) break
  }
  return { userEmail, meetings }
}

// ── Fathom ─────────────────────────────────────────────────────────────────

type FathomMeeting = {
  recording_id?: number | string; title?: string | null; meeting_title?: string | null; url?: string | null; share_url?: string | null
  created_at?: string | null; scheduled_start_time?: string | null; recording_start_time?: string | null
  calendar_invitees?: { name?: string | null; email?: string | null }[] | null
  recorded_by?: { name?: string | null; email?: string | null } | null
  default_summary?: { markdown_formatted?: string | null } | null
}
const FATHOM = 'https://api.fathom.ai/external/v1'
const fathom = (key: string, pathAndQuery: string) => call(`${FATHOM}${pathAndQuery}`, { headers: { 'x-api-key': key } }, 'Fathom')

export function meetingFromFathom(m: FathomMeeting): Meeting | null {
  const at = iso(m.recording_start_time) ?? iso(m.scheduled_start_time) ?? iso(m.created_at)
  if (m.recording_id == null || !at) return null
  return {
    id: String(m.recording_id), title: (m.meeting_title || m.title)?.trim() || null, at, url: m.share_url || m.url || null,
    participants: dedupe([party(m.recorded_by?.email, m.recorded_by?.name), ...(m.calendar_invitees ?? []).map((i) => party(i.email, i.name))]),
    total: null, headers: [], summary: m.default_summary?.markdown_formatted?.trim() || null,
  }
}

async function fathomMeetings(key: string, since: string | null): Promise<{ userEmail: string | null; meetings: Meeting[] }> {
  const meetings: Meeting[] = []
  const recorders = new Map<string, number>()
  let cursor: string | null = null
  for (let page = 0; page < 2_000; page++) {
    const q = new URLSearchParams()
    if (since) q.set('created_after', since)
    if (cursor) q.set('cursor', cursor)
    const body = (await fathom(key, `/meetings?${q}`)) as { items?: FathomMeeting[]; next_cursor?: string | null } | null
    for (const it of body?.items ?? []) {
      const m = meetingFromFathom(it)
      if (m) meetings.push(m)
      const r = it.recorded_by?.email?.toLowerCase()
      if (r) recorders.set(r, (recorders.get(r) ?? 0) + 1)
    }
    cursor = body?.next_cursor ?? null
    if (!cursor) break
  }
  // a chave é de uma pessoa: quem gravou mais reuniões é ela
  const userEmail = [...recorders.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  return { userEmail, meetings }
}

/** Todas as reuniões desde `since` (ou todas, na primeira vez), com participantes. */
export function listMeetings(source: KeySource, key: string, since: string | null) {
  return source === 'fireflies' ? firefliesMeetings(key, since) : fathomMeetings(key, since)
}

/** Confere a chave com uma chamada leve. */
export async function checkKey(source: KeySource, key: string) {
  if (source === 'fireflies') await ff(key, 'query { user { email } }')
  else await fathom(key, '/meetings')
}

/** Resumos de algumas reuniões, na hora (pro chat). */
export async function meetingSummaries(source: KeySource, key: string, ids: string[], dates: Map<string, string>): Promise<Meeting[]> {
  const out: Meeting[] = []
  if (source === 'fireflies') {
    for (const id of ids) {
      const data = await ff(key, `query($id: String!) { transcript(id: $id) { ${FF_FIELDS} summary { overview short_summary action_items } } }`, { id })
      const m = meetingFromFireflies(data.transcript as FfTranscript)
      if (m) out.push(m)
    }
    return out
  }
  // Fathom: busca as reuniões do dia de cada uma, com o resumo, e pega a certa pelo id
  for (const id of ids) {
    const day = dates.get(id)
    if (!day) continue
    const t = Date.parse(day)
    const q = new URLSearchParams({ created_after: new Date(t - 36e5 * 24).toISOString(), created_before: new Date(t + 36e5 * 24).toISOString(), include_summary: 'true' })
    let cursor: string | null = null
    for (let page = 0; page < 10; page++) {
      if (cursor) q.set('cursor', cursor)
      const body = (await fathom(key, `/meetings?${q}`)) as { items?: FathomMeeting[]; next_cursor?: string | null } | null
      const hit = (body?.items ?? []).find((it) => String(it.recording_id) === id)
      if (hit) { const m = meetingFromFathom(hit); if (m) out.push(m); break }
      cursor = body?.next_cursor ?? null
      if (!cursor) break
    }
  }
  return out
}

/** Busca por assunto (só o Fireflies tem: procura no título). */
export async function searchFireflies(key: string, q: string, limit: number): Promise<Meeting[]> {
  const data = await ff(key, `query($q: String, $limit: Int) { transcripts(keyword: $q, limit: $limit) { ${FF_FIELDS} } }`, { q, limit })
  return ((data.transcripts as FfTranscript[] | null) ?? []).map(meetingFromFireflies).filter((m): m is Meeting => !!m)
}
