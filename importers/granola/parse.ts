// Lê as respostas do MCP do Granola (search_meetings e get_meetings). Elas vêm como texto com tags:
//   <pagination has_more="true" next_cursor="…" />
//   <meetings_data connected_user_email="voce@x.com" url_template="https://…/d/{id}?…">
//     <meeting id="…" title="…" meeting_at="2026-12-02T14:00:00-03:00" created_at="…" organizer="Ana (ana@x.com)">
//       <known_participants>Ana Souza (ana@x.com), Bruno - Acme (bruno@acme.com), carla@y.com</known_participants>
//       <note_headers>…</note_headers>   (busca)   ·   <summary>markdown</summary>   (get_meetings)
//     </meeting>
//   </meetings_data>

export type Party = { email: string; name: string | null }
export type Meeting = {
  id: string
  title: string | null
  /** início (do convite quando tem; senão, quando a nota foi criada), em ISO UTC */
  at: string
  url: string | null
  /** organizador primeiro; sem repetir email */
  participants: Party[]
  /** total de participantes quando o Granola cortou a lista (max_participants) */
  total: number | null
  headers: string[]
  summary: string | null
}
export type MeetingPage = { userEmail: string | null; meetings: Meeting[]; hasMore: boolean; nextCursor: string | null }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
export const decode = (s: string) =>
  s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e.toLowerCase()] ?? m)

const attrs = (s: string): Record<string, string> => Object.fromEntries([...s.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], decode(m[2])]))
const inner = (body: string, tag: string) => new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)</${tag}>`).exec(body)
const iso = (s: string | undefined) => {
  const t = s ? Date.parse(s) : NaN
  return Number.isNaN(t) ? null : new Date(t).toISOString()
}

/** "Ana Souza (ana@x.com), Bruno - Acme (bruno@acme.com), carla@y.com" → participantes com nome quando houver. */
export function parseParties(text: string): Party[] {
  const out: Party[] = []
  const seen = new Set<string>()
  // cada um é "Nome (email)" (o nome pode ter um parêntese antes, "Ana (Acme) Ana (email)") ou só o email
  for (const m of decode(text).matchAll(/([^,]*?)\(\s*([^()\s,]+@[^()\s,]+)\s*\)|([^\s,()<>]+@[^\s,()<>]+)/g)) {
    const email = (m[2] ?? m[3]).toLowerCase().replace(/[.;]+$/, '')
    if (seen.has(email)) continue
    seen.add(email)
    out.push({ email, name: m[2] ? cleanName(m[1]) : null })
  }
  return out
}

function cleanName(raw: string): string | null {
  let s = raw.trim()
  // "Ana (Acme) Ana Souza" → o que vem depois do último parêntese; "(Acme)" sozinho → o que vem antes
  if (s.includes(')')) s = s.slice(s.lastIndexOf(')') + 1).trim() || s.slice(0, s.indexOf('(')).trim()
  // "Bruno Lima - Acme" / "Bruno | Acme" → só o nome
  s = s.split(/\s+[-–—|·]\s+/)[0].replace(/^["'“‘]+|["'”’]+$/g, '').trim()
  return s && !s.includes('@') ? s : null
}

export function parseMeetings(text: string): MeetingPage {
  const page = attrs(/<pagination\b([^>]*)>/.exec(text)?.[1] ?? '')
  const data = attrs(/<meetings_data\b([^>]*)>/.exec(text)?.[1] ?? '')
  const template = data.url_template ?? null
  const meetings: Meeting[] = []
  // <meeting …> (não pega <meetings_data> nem <upcoming_meeting>: reunião futura não é encontro)
  for (const m of text.matchAll(/<meeting\b([^>]*)>([\s\S]*?)<\/meeting>/g)) {
    const a = attrs(m[1])
    const at = iso(a.meeting_at) ?? iso(a.created_at)
    if (!a.id || !at) continue
    const known = inner(m[2], 'known_participants')
    const participants = parseParties(a.organizer ?? '')
    for (const p of parseParties(known?.[2] ?? '')) {
      const same = participants.find((x) => x.email === p.email)
      if (!same) participants.push(p)
      else if (!same.name) same.name = p.name
    }
    const total = Number(attrs(known?.[1] ?? '').total)
    meetings.push({
      id: a.id,
      title: a.title?.trim() || null,
      at,
      url: a.url || (template ? template.replace('{id}', encodeURIComponent(a.id)) : null),
      participants,
      total: Number.isFinite(total) && total > 0 ? total : null,
      headers: (inner(m[2], 'note_headers')?.[2] ?? '').split('\n').map((l) => decode(l).trim()).filter(Boolean),
      summary: inner(m[2], 'summary') ? decode(inner(m[2], 'summary')![2]).trim() || null : null,
    })
  }
  return {
    userEmail: data.connected_user_email?.toLowerCase() || /<connected_user_email>([^<]+)<\/connected_user_email>/.exec(text)?.[1]?.trim().toLowerCase() || null,
    meetings,
    hasMore: page.has_more === 'true',
    nextCursor: page.next_cursor || null,
  }
}
