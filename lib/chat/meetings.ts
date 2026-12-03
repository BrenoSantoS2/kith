import type Anthropic from '@anthropic-ai/sdk'
import type { DB } from '../../db'
import { parseMeetings, type Meeting } from '../../importers/granola/parse'
import { GranolaSession, granolaStatus } from '../granola/mcp'
import { KEY_SOURCES, meetingSummaries, searchFireflies, type KeySource } from '../meetings/providers'
import { apiKeyOf } from '../meetings/sync'

// Ferramenta do chat pras reuniões gravadas no Granola. Lê na hora, direto do Granola (pelo MCP, com a conta
// conectada): o banco local só sabe quem estava em cada reunião, nunca o que foi dito. O resumo volta pra IA como
// as mensagens de read_conversation; emails ficam de fora (só nomes, ou o domínio de quem veio sem nome).

export const MEETING_TOOL: Anthropic.Beta.BetaTool = {
  name: 'meeting_notes',
  description: `Reuniões gravadas nas ferramentas de notas de reunião do usuário (Granola, Fireflies, Fathom), lidas na hora. Com person_id: as reuniões mais recentes com a pessoa, com o resumo do Granola (decisões, combinados, próximos passos), participantes e data. Com query: busca por assunto nos títulos, resumos e notas e devolve a lista com os tópicos (sem o resumo); depois leia as que importam com meeting_ids. Use pra "o que conversei com X", "o que ficou combinado", preparar uma reunião ou um follow-up. Cada leitura com resumo gasta da cota da ferramenta: peça poucas (limit).`,
  input_schema: {
    type: 'object',
    properties: {
      person_id: { type: 'integer' },
      query: { type: 'string', description: 'assunto, empresa ou pessoa, em texto livre' },
      meeting_ids: { type: 'array', items: { type: 'string' }, description: 'ids que vieram de uma busca (máximo 10)' },
      limit: { type: 'integer', description: 'padrão 3, máximo 10' },
    },
    additionalProperties: false,
  },
}

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g
const SUMMARY_MAX = 6000

/** Só nomes: quem veio sem nome aparece como "alguém de acme.com". */
const who = (m: Meeting) => m.participants.map((p) => p.name ?? `alguém de ${p.email.split('@')[1]}`)
const day = (iso: string) => iso.slice(0, 10)

type Src = 'granola' | KeySource
const NAME: Record<Src, string> = { granola: 'Granola', fireflies: 'Fireflies', fathom: 'Fathom' }
/** As ferramentas de reunião conectadas agora. */
function connectedSources(db: DB): Src[] {
  return [...(granolaStatus(db).connected ? ['granola' as const] : []), ...KEY_SOURCES.filter((s) => !!apiKeyOf(db, s))]
}
export const anyMeetingSource = (db: DB) => connectedSources(db).length > 0
/** Id que vai pra IA e volta em meeting_ids: "<fonte>:<id>" (sem fonte = Granola). */
const ref = (src: Src, id: string) => `${src}:${id}`
const parseRef = (r: string, sources: Src[]): { src: Src; id: string } => {
  const m = /^(granola|fireflies|fathom):(.+)$/.exec(r)
  return m && sources.includes(m[1] as Src) ? { src: m[1] as Src, id: m[2] } : { src: 'granola', id: r }
}

export async function meetingNotes(db: DB, input: { person_id?: number; query?: string; meeting_ids?: string[]; limit?: number }) {
  const sources = connectedSources(db)
  if (!sources.length) return { error: 'nenhuma ferramenta de reunião conectada (Importar › Granola, Fireflies ou Fathom)' }
  const limit = Math.min(Math.max(Math.round(input.limit ?? 3), 1), 10)
  let granola: GranolaSession | null = null
  const g = () => (granola ??= new GranolaSession(db))

  // por assunto: só a lista (o resumo de cada uma custa uma leitura)
  if (input.query && !input.meeting_ids?.length && input.person_id == null) {
    const found: { src: Src; m: Meeting }[] = []
    if (sources.includes('granola')) for (const m of parseMeetings(await g().call('search_meetings', { query: input.query, limit: Math.max(limit, 10), max_participants: 15 })).meetings) found.push({ src: 'granola', m })
    if (sources.includes('fireflies')) for (const m of await searchFireflies(apiKeyOf(db, 'fireflies')!, input.query, 10)) found.push({ src: 'fireflies', m })
    return {
      found: found.length,
      meetings: found.sort((a, b) => b.m.at.localeCompare(a.m.at)).map(({ src, m }) => ({ id: ref(src, m.id), source: NAME[src], title: m.title, date: day(m.at), participants: who(m), topics: m.headers.slice(0, 12) })),
    }
  }

  let picks: { src: Src; id: string; at?: string }[] = (input.meeting_ids ?? []).filter((x) => typeof x === 'string' && x).slice(0, 10).map((r) => parseRef(r, sources))
  let person: { id: number; name: string | null } | null = null
  if (!picks.length && input.person_id != null) {
    const id = (db.prepare(`SELECT COALESCE(person_id, contact_id) FROM contact_stats WHERE contact_id = ?`).pluck().get(input.person_id) as number | undefined) ?? input.person_id
    const name = db.prepare(`SELECT display_name FROM contact WHERE id = ?`).pluck().get(id) as string | null | undefined
    if (name === undefined) return { error: `pessoa ${input.person_id} não existe` }
    person = { id, name }
    // as reuniões que o Kith já importou com a pessoa (ext_id = meet:<reunião>:<email>), da mais recente
    picks = (db.prepare(`
      SELECT i.source src, substr(i.ext_id, 6, instr(substr(i.ext_id, 6), ':') - 1) id, max(i.timestamp) at
      FROM interaction i JOIN contact_stats s ON s.contact_id = i.contact_id
      WHERE i.source IN (SELECT value FROM json_each(?)) AND COALESCE(s.person_id, i.contact_id) = ?
      GROUP BY i.source, id ORDER BY at DESC LIMIT ?`).all(JSON.stringify(sources), id, limit) as { src: Src; id: string; at: string }[])
    // nada importado ainda (reunião nova, ou a pessoa sem email no convite): procura no Granola pelo email ou nome
    if (!picks.length && sources.includes('granola')) {
      const emails = db.prepare(`SELECT DISTINCT e.email FROM contact_email e JOIN contact_stats s ON s.contact_id = e.contact_id WHERE COALESCE(s.person_id, e.contact_id) = ? LIMIT 3`).pluck().all(id) as string[]
      for (const participant of [...emails, ...(name ? [name] : [])]) {
        picks = parseMeetings(await g().call('search_meetings', { participant, limit, max_participants: 15 })).meetings.map((m) => ({ src: 'granola' as const, id: m.id }))
        if (picks.length) break
      }
    }
    if (!picks.length) return { person, meetings: [], note: `nenhuma reunião gravada com essa pessoa (${sources.map((s) => NAME[s]).join(', ')})` }
  }
  if (!picks.length) return { error: 'passe person_id, query ou meeting_ids' }

  // lê os resumos, uma fonte por vez
  const got: { src: Src; m: Meeting }[] = []
  for (const src of sources) {
    const mine = picks.filter((p) => p.src === src)
    if (!mine.length) continue
    if (src === 'granola') {
      for (const m of parseMeetings(await g().call('get_meetings', { meeting_ids: mine.map((p) => p.id), max_participants: 15 })).meetings) got.push({ src, m })
    } else {
      const dates = new Map(mine.filter((p) => p.at).map((p) => [p.id, p.at!]))
      for (const m of await meetingSummaries(src, apiKeyOf(db, src)!, mine.map((p) => p.id), dates)) got.push({ src, m })
    }
  }
  return {
    ...(person ? { person } : {}),
    meetings: got.sort((a, b) => b.m.at.localeCompare(a.m.at)).map(({ src, m }) => ({
      id: ref(src, m.id), source: NAME[src], title: m.title, date: day(m.at), participants: who(m),
      summary: m.summary ? m.summary.replace(EMAIL, '[email]').slice(0, SUMMARY_MAX) : null,
      ...(m.summary ? {} : { topics: m.headers }),
    })),
  }
}
