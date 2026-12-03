import type Anthropic from '@anthropic-ai/sdk'
import type { DB } from '../../db'
import { parseMeetings, type Meeting } from '../../importers/granola/parse'
import { GranolaSession, granolaStatus } from '../granola/mcp'

// Ferramenta do chat pras reuniões gravadas no Granola. Lê na hora, direto do Granola (pelo MCP, com a conta
// conectada): o banco local só sabe quem estava em cada reunião, nunca o que foi dito. O resumo volta pra IA como
// as mensagens de read_conversation; emails ficam de fora (só nomes, ou o domínio de quem veio sem nome).

export const MEETING_TOOL: Anthropic.Beta.BetaTool = {
  name: 'meeting_notes',
  description: `Reuniões gravadas no Granola (o app de notas de reunião do usuário), lidas na hora. Com person_id: as reuniões mais recentes com a pessoa, com o resumo do Granola (decisões, combinados, próximos passos), participantes e data. Com query: busca por assunto nos títulos, resumos e notas e devolve a lista com os tópicos (sem o resumo); depois leia as que importam com meeting_ids. Use pra "o que conversei com X", "o que ficou combinado", preparar uma reunião ou um follow-up. Cada leitura com resumo gasta da cota do Granola: peça poucas (limit).`,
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

export async function meetingNotes(db: DB, input: { person_id?: number; query?: string; meeting_ids?: string[]; limit?: number }) {
  if (!granolaStatus(db).connected) return { error: 'o Granola não está conectado (Importar › Granola)' }
  const limit = Math.min(Math.max(Math.round(input.limit ?? 3), 1), 10)
  const session = new GranolaSession(db)

  // por assunto: só a lista (o resumo de cada uma custa uma leitura)
  if (input.query && !input.meeting_ids?.length && input.person_id == null) {
    const page = parseMeetings(await session.call('search_meetings', { query: input.query, limit: Math.max(limit, 10), max_participants: 15 }))
    return {
      found: page.meetings.length,
      meetings: page.meetings.map((m) => ({ id: m.id, title: m.title, date: day(m.at), participants: who(m), topics: m.headers.slice(0, 12) })),
    }
  }

  let ids = (input.meeting_ids ?? []).filter((x) => typeof x === 'string' && x).slice(0, 10)
  let person: { id: number; name: string | null } | null = null
  if (!ids.length && input.person_id != null) {
    const id = (db.prepare(`SELECT COALESCE(person_id, contact_id) FROM contact_stats WHERE contact_id = ?`).pluck().get(input.person_id) as number | undefined) ?? input.person_id
    const name = db.prepare(`SELECT display_name FROM contact WHERE id = ?`).pluck().get(id) as string | null | undefined
    if (name === undefined) return { error: `pessoa ${input.person_id} não existe` }
    person = { id, name }
    // as reuniões que o Kith já importou com a pessoa (ext_id = meet:<reunião>:<email>), da mais recente
    ids = (db.prepare(`
      SELECT substr(i.ext_id, 6, instr(substr(i.ext_id, 6), ':') - 1) mid, max(i.timestamp) at
      FROM interaction i JOIN contact_stats s ON s.contact_id = i.contact_id
      WHERE i.source = 'granola' AND COALESCE(s.person_id, i.contact_id) = ?
      GROUP BY mid ORDER BY at DESC LIMIT ?`).all(id, limit) as { mid: string }[]).map((r) => r.mid)
    // nada importado ainda (reunião nova, ou a pessoa sem email no convite): procura no Granola pelo email ou nome
    if (!ids.length) {
      const emails = db.prepare(`SELECT DISTINCT e.email FROM contact_email e JOIN contact_stats s ON s.contact_id = e.contact_id WHERE COALESCE(s.person_id, e.contact_id) = ? LIMIT 3`).pluck().all(id) as string[]
      for (const participant of [...emails, ...(name ? [name] : [])]) {
        const page = parseMeetings(await session.call('search_meetings', { participant, limit, max_participants: 15 }))
        ids = page.meetings.map((m) => m.id)
        if (ids.length) break
      }
    }
    if (!ids.length) return { person, meetings: [], note: 'nenhuma reunião gravada no Granola com essa pessoa' }
  }
  if (!ids.length) return { error: 'passe person_id, query ou meeting_ids' }

  const page = parseMeetings(await session.call('get_meetings', { meeting_ids: ids, max_participants: 15 }))
  return {
    ...(person ? { person } : {}),
    meetings: page.meetings.sort((a, b) => b.at.localeCompare(a.at)).map((m) => ({
      id: m.id, title: m.title, date: day(m.at), participants: who(m),
      summary: m.summary ? m.summary.replace(EMAIL, '[email]').slice(0, SUMMARY_MAX) : null,
      ...(m.summary ? {} : { topics: m.headers }),
    })),
  }
}
