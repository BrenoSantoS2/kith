import type Anthropic from '@anthropic-ai/sdk'
import { refreshStats, type DB } from '../../db'
import { FUNCTIONS, SECTORS, SENIORITY, SUBSECTORS } from '../../db/classify'
import { normalizeCompany } from '../../db/mapping'
import { introducersFor, loadCompany } from '../companies'
import { decide } from '../matches'
import { loadPerson } from '../person'
import { listContacts, type TierFilter } from '../queries'
import { relationshipDynamics } from './dynamics'
import { anyMeetingSource, meetingNotes, MEETING_TOOL } from './meetings'
import { addMemory, notesByPerson, removeMemory } from './memory'
import { readConversation, searchMessages } from './messages'
import { businessCircle } from './self'

// Ferramentas do chat: leitura do banco local. O que volta daqui vai pra API da Anthropic:
// metadados (nome, cargo, empresa, contagens, datas) e, em search_messages/read_conversation, texto de mensagens.
// Nunca telefone ou email completo.

const TIER_LABEL: Record<string, string> = { proximo: 'próximo (vocês conversam)', conhecido: 'conhecido', periferia: 'periferia (contato fraco)' }

type Brief = {
  id: number; name: string | null; link: string; tier: string; company: string | null; position: string | null
  sector: string | null; seniority: string | null; sources: string[]; messages: number; last_interaction: string | null
  work_email_domains?: string[]; notes?: string[]
}

const FREE_MAIL = /^(gmail|googlemail|hotmail|outlook|live|yahoo|icloud|me|mac|uol|bol|terra|ig|globo|msn|aol|proton|protonmail)\./

/** Domínios de email de trabalho da pessoa (todos os registros dela): pista de empresa quando a rede não sabe. */
function workDomains(db: DB, id: number): string[] {
  const emails = db.prepare(`SELECT e.email FROM contact_email e JOIN contact_stats s ON s.contact_id = e.contact_id WHERE COALESCE(s.person_id, s.contact_id) = ?`).pluck().all(id) as string[]
  return [...new Set(emails.map((e) => e.split('@')[1]?.toLowerCase()).filter((d): d is string => !!d && !FREE_MAIL.test(d)))]
}

function briefs(db: DB, ids: number[]): Brief[] {
  if (!ids.length) return []
  const rows = db.prepare(`
    SELECT c.id, c.display_name name, COALESCE(s.tier, 'periferia') tier, COALESCE(s.company, c.company) company, COALESCE(s.position, c.position) position,
      s.sector, s.seniority, COALESCE(s.sources, json_array(c.source)) sources, COALESCE(s.msg_total, 0) messages, s.last_interaction
    FROM contact c LEFT JOIN contact_stats s ON s.contact_id = c.id WHERE c.id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids)) as (Omit<Brief, 'sources' | 'link'> & { sources: string })[]
  const byId = new Map(rows.map((r) => [r.id, r]))
  const notes = notesByPerson(db)
  return ids.map((id) => byId.get(id)).filter((r) => !!r).map((r) => {
    const domains = workDomains(db, r.id)
    return {
      ...r, link: `/contacts/${r.id}`, tier: TIER_LABEL[r.tier] ?? r.tier,
      sector: r.sector ? SECTORS[r.sector as keyof typeof SECTORS] ?? r.sector : null,
      seniority: r.seniority ? SENIORITY[r.seniority as keyof typeof SENIORITY] ?? r.seniority : null,
      sources: safeJson<string[]>(r.sources, []),
      ...(domains.length ? { work_email_domains: domains } : {}),
      ...(notes.has(r.id) ? { notes: notes.get(r.id) } : {}),
    }
  })
}

function safeJson<T>(s: string | null, fallback: T): T {
  try { return s ? (JSON.parse(s) as T) : fallback } catch { return fallback }
}

/** Registro qualquer → pessoa unificada (o principal). */
const primaryOf = (db: DB, contactId: number) =>
  (db.prepare(`SELECT COALESCE(person_id, contact_id) FROM contact_stats WHERE contact_id = ?`).pluck().get(contactId) as number | undefined) ?? contactId

const uniq = (xs: number[]) => [...new Set(xs)]
const isSelf = (db: DB, id: number) => !!db.prepare(`SELECT is_self FROM contact_stats WHERE contact_id = ?`).pluck().get(id)

function companyKeyFor(db: DB, name: string): string | null {
  const k = normalizeCompany(name)
  if (k && db.prepare(`SELECT 1 FROM company WHERE key = ?`).get(k)) return k
  const like = db.prepare(`SELECT key FROM company WHERE kith_fold(name) LIKE ? ORDER BY people DESC LIMIT 1`).pluck().get(`%${(k ?? name).toLowerCase()}%`) as string | undefined
  return like ?? null
}

// ── ferramentas ────────────────────────────────────────────────────────────

const SEARCH_SORTS: Record<string, { sort: string; dir: 'asc' | 'desc' }> = {
  proximidade: { sort: 'score', dir: 'desc' }, mais_antigo: { sort: 'last_interaction', dir: 'asc' }, mais_recente: { sort: 'last_interaction', dir: 'desc' },
  senioridade: { sort: 'seniority', dir: 'desc' }, mensagens: { sort: 'msg_total', dir: 'desc' },
}

export function searchPeople(db: DB, input: { query?: string; tier?: string; sector?: string; subsector?: string; function?: string; seniority?: string; company?: string; inactive_days?: number; sort?: string; limit?: number; offset?: number }) {
  const company = input.company ? companyKeyFor(db, input.company) : undefined
  if (input.company && !company) return { total: 0, people: [], note: `nenhuma empresa “${input.company}” na rede` }
  const tier = (['proximo', 'conhecido', 'periferia', 'todos', 'pessoas'].includes(input.tier ?? '') ? input.tier : 'todos') as TierFilter
  const { total, rows } = listContacts(db, {
    q: input.query || undefined, tier, sector: input.sector || undefined, subsector: input.subsector || undefined, func: input.function || undefined,
    seniority: input.seniority || undefined, company: company ?? undefined, limit: Math.min(Math.max(input.limit ?? 15, 1), 60), offset: Math.max(input.offset ?? 0, 0),
    staleDays: input.inactive_days && input.inactive_days > 0 ? input.inactive_days : undefined, ...(SEARCH_SORTS[input.sort ?? ''] ?? {}),
  })
  return { total, offset: input.offset ?? 0, people: briefs(db, rows.map((r) => r.id)) }
}

export function getPerson(db: DB, input: { id: number }) {
  const id = primaryOf(db, input.id)
  const p = loadPerson(db, id)
  if (!p || isSelf(db, id)) return { error: `pessoa ${input.id} não existe` }
  const [brief] = briefs(db, [id])
  return {
    ...brief,
    score: Math.round(p.score * 100) / 100,
    messages: { total: p.msgTotal, sent_by_you: p.msgOut, received: p.msgIn, first: p.first, last: p.last },
    groups_in_common: p.groupCount,
    channels: p.channels.map((c) => ({ channel: c.label, summary: c.summary, details: c.details, last: c.last })),
    circles: p.circles.slice(0, 12).map((c) => ({ name: c.name, kind: c.kind })),
    activity_by_month: p.months.slice(-12),
    has_whatsapp: p.channels.some((c) => c.kind === 'whatsapp'),
    email_domains: [...new Set(p.emails.map((e) => e.split('@')[1]).filter(Boolean))],
  }
}

/** Dinâmica da relação (conversa privada), com comparação com as outras relações do usuário. */
export function relationship(db: DB, input: { id: number }) {
  const id = primaryOf(db, input.id)
  if (isSelf(db, id)) return { error: 'essa pessoa é você' }
  const [person] = briefs(db, [id])
  if (!person) return { error: `pessoa ${input.id} não existe` }
  const d = relationshipDynamics(db, id)
  if (!d) return { person, error: 'vocês não têm conversa privada importada (WhatsApp, Instagram ou LinkedIn): só dá pra ver grupos e canais em get_person' }
  return { person, ...d }
}

/**
 * Junta duas pessoas que são a mesma (dois cadastros: "Leo" do WhatsApp e "Leonardo Fischel" do LinkedIn), como o
 * botão "unir com…" do perfil: grava a decisão e recalcula a rede. separate = desfaz (ficam separadas pra sempre).
 */
export function mergePeople(db: DB, input: { a: number; b: number; separate?: boolean }) {
  const exists = (id: number) => !!db.prepare(`SELECT 1 FROM contact WHERE id = ?`).get(id)
  if (!exists(input.a) || !exists(input.b)) return { error: `pessoa ${exists(input.a) ? input.b : input.a} não existe` }
  if (isSelf(db, primaryOf(db, input.a)) || isSelf(db, primaryOf(db, input.b))) return { error: 'uma das duas é o próprio usuário' }
  if (!input.separate && primaryOf(db, input.a) === primaryOf(db, input.b)) return { already: true, person: briefs(db, [primaryOf(db, input.a)])[0] }
  decide(db, input.a, input.b, input.separate ? 'different' : 'same')
  refreshStats(db)
  const [a, b] = [primaryOf(db, input.a), primaryOf(db, input.b)]
  return input.separate
    ? { separated: a !== b, people: briefs(db, [a, b]) }
    : { merged: a === b, person: briefs(db, [a])[0], note: 'agora é uma pessoa só em todo o app (mapa, perfil, busca e chat)' }
}

export function pathTo(db: DB, input: { id: number }) {
  const id = primaryOf(db, input.id)
  if (isSelf(db, id)) return { error: 'essa pessoa é você' }
  const [target] = briefs(db, [id])
  if (!target) return { error: `pessoa ${input.id} não existe` }
  const companyKey = db.prepare(`SELECT company_key FROM contact_stats WHERE contact_id = ?`).pluck().get(id) as string | null
  const raw = db.prepare(`SELECT tier FROM contact_stats WHERE contact_id = ?`).pluck().get(id) as string | null
  const intros = introducersFor(db, id, companyKey, 6)
  const colleagues = companyKey
    ? (db.prepare(`SELECT contact_id FROM contact_stats WHERE company_key = ? AND tier IN ('proximo', 'conhecido') AND is_self = 0 AND COALESCE(person_id, contact_id) = contact_id AND contact_id != ? ORDER BY score DESC LIMIT 6`).pluck().all(companyKey, id) as number[])
    : []
  return {
    target,
    direct: raw === 'proximo',
    advice: raw === 'proximo' ? 'vocês já conversam: fale direto' : intros.length ? 'peça intro a um dos introdutores' : raw === 'conhecido' ? 'vocês se conhecem mas não conversam: mensagem direta retomando o contexto' : 'sem caminho quente na rede: abordagem fria',
    introducers: intros.map((i) => ({ ...briefs(db, [i.id])[0], how: i.via })),
    colleagues_you_know: briefs(db, colleagues.filter((c) => !intros.some((i) => i.id === c))),
  }
}

export function companyPeople(db: DB, input: { company: string }) {
  const key = companyKeyFor(db, input.company)
  if (!key) return { error: `nenhuma empresa “${input.company}” na rede`, people: [] }
  const c = loadCompany(db, key)
  if (!c) return { error: `nenhuma empresa “${input.company}” na rede`, people: [] }
  return {
    company: { name: c.name, link: `/companies/${encodeURIComponent(c.key)}`, sector: SECTORS[c.sector as keyof typeof SECTORS] ?? c.sector, subsector: c.subsector ? SUBSECTORS[c.subsector] ?? c.subsector : null, people: c.people, known: c.known },
    people: c.members.slice(0, 20).map((m) => ({
      ...briefs(db, [m.id])[0],
      introducers: m.introducers.map((i) => ({ id: i.id, name: i.name, link: `/contacts/${i.id}`, how: i.via })),
    })),
  }
}

/** Reconhece alguém a partir do que a pessoa colar: URL do LinkedIn/Instagram, email, telefone ou nome. */
export function resolvePerson(db: DB, input: { text: string }) {
  const text = input.text.trim()
  const found = (ids: number[], how: string) => {
    const people = briefs(db, uniq(ids.map((i) => primaryOf(db, i))).filter((i) => !isSelf(db, i)))
    return { matched_by: how, in_network: people.length > 0, people }
  }
  const li = text.match(/linkedin\.com\/in\/([^/?#\s]+)/i)
  if (li) {
    const slug = decodeURIComponent(li[1]).toLowerCase()
    const ids = db.prepare(`SELECT id FROM contact WHERE profile_url IS NOT NULL AND instr(lower(profile_url), ?) > 0`).pluck().all(`/in/${slug}`) as number[]
    return { ...found(ids, 'url do LinkedIn'), slug }
  }
  const ig = text.match(/instagram\.com\/([A-Za-z0-9._]+)/i) ?? text.match(/^@([A-Za-z0-9._]+)$/)
  if (ig) return found(db.prepare(`SELECT id FROM contact WHERE lower(handle) = ?`).pluck().all(ig[1].toLowerCase()) as number[], 'handle do Instagram')
  const email = text.match(/[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}/i)
  if (email) {
    const e = email[0].toLowerCase()
    const r = found(db.prepare(`SELECT contact_id FROM contact_email WHERE lower(email) = ?`).pluck().all(e) as number[], 'email')
    if (r.in_network) return r
    const domain = e.split('@')[1]
    const sameDomain = db.prepare(`SELECT DISTINCT contact_id FROM contact_email WHERE lower(email) LIKE ? LIMIT 30`).pluck().all(`%@${domain}`) as number[]
    return { ...r, same_email_domain: briefs(db, uniq(sameDomain.map((i) => primaryOf(db, i))).filter((i) => !isSelf(db, i))).slice(0, 10) }
  }
  const digits = text.replace(/\D/g, '')
  if (digits.length >= 8 && digits.length === text.replace(/[\s()+.-]/g, '').length) {
    return found(db.prepare(`SELECT contact_id FROM contact_phone WHERE replace(COALESCE(e164, raw), '+', '') LIKE ?`).pluck().all(`%${digits.slice(-9)}`) as number[], 'telefone')
  }
  const { rows } = listContacts(db, { q: text, tier: 'todos', limit: 10 })
  return found(rows.map((r) => r.id), 'nome')
}

const SEN_WEIGHT: Record<string, number> = { clevel: 5, diretoria: 4, gestao: 2.5, pleno: 1.2, junior: 0.6, estagio: 0.3 }
const TIER_WEIGHT: Record<string, number> = { proximo: 1, conhecido: 0.35, periferia: 0.1 }

/** Quem da rede tem peso (senioridade) e relação boa o bastante pra abrir porta. */
export function influencers(db: DB, input: { sector?: string; subsector?: string; query?: string; function?: string; limit?: number }) {
  const where = [`s.is_self = 0`, `COALESCE(s.person_id, s.contact_id) = s.contact_id`, `s.tier IN ('proximo', 'conhecido')`, `s.seniority IN ('clevel', 'diretoria', 'gestao')`]
  const args: Record<string, unknown> = {}
  if (input.sector) { where.push(`s.sector = @sector`); args.sector = input.sector }
  if (input.subsector) { where.push(`s.subsector = @subsector`); args.subsector = input.subsector }
  if (input.function) { where.push(`s.func = @func`); args.func = input.function }
  if (input.query) { where.push(`s.search LIKE @q`); args.q = `%${input.query.toLowerCase()}%` }
  const rows = db.prepare(`
    SELECT s.contact_id id, s.tier, s.seniority, s.score, s.msg_total, s.last_interaction, COALESCE(co.people, 0) co_people
    FROM contact_stats s LEFT JOIN company co ON co.key = s.company_key WHERE ${where.join(' AND ')}`).all(args) as { id: number; tier: string; seniority: string; score: number; msg_total: number; last_interaction: string | null; co_people: number }[]
  const recent = (d: string | null) => (d && Date.now() - Date.parse(d) < 180 * 86400e3 ? 1.3 : 1)
  const ranked = rows
    .map((r) => ({ ...r, rank: SEN_WEIGHT[r.seniority] * TIER_WEIGHT[r.tier] * (1 + Math.log1p(r.score) / 3) * recent(r.last_interaction) * (1 + Math.log1p(r.co_people) / 6) }))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, Math.min(Math.max(input.limit ?? 20, 1), 50))
  const known = new Set(ranked.map((r) => r.id))
  const circle = input.sector || input.subsector || input.function || input.query ? [] : businessCircle(db).filter((p) => !known.has(p.id) && !p.position)
  return {
    note: 'ordenado por senioridade × força da relação × recência. Pesquise na web as empresas dos nomes que importam antes de dizer quanto pesam no mercado.',
    total: rows.length,
    people: briefs(db, ranked.map((r) => r.id)),
    business_circle_without_profile: circle.length ? {
      note: 'próximos SEM cargo na rede que estão nos grupos de negócio do usuário (conselho, sócios, jurídico, empresa dele). Costumam ser os mais pesados: conselheiros, investidores, mentores. Pesquise na web (nome + domínio de email) antes de descartar.',
      people: briefs(db, circle.slice(0, 15).map((p) => p.id)).map((b, i) => ({ ...b, groups: circle[i].groups })),
    } : undefined,
  }
}

/**
 * Pontes até uma empresa (ou várias: as atuais e passadas do alvo, fundos, conselhos).
 * 1º grau: quem você conhece lá. 2º grau: seus próximos que estão em grupos pequenos ou reuniões com gente de lá.
 */
export function bridges(db: DB, input: { companies?: string[]; domains?: string[] }) {
  const out: unknown[] = []
  const targetIds = new Map<number, string>() // contato (qualquer registro) → empresa
  for (const name of (input.companies ?? []).slice(0, 10)) {
    const key = companyKeyFor(db, name)
    if (!key) { out.push({ company: name, found: false }); continue }
    const ids = db.prepare(`SELECT contact_id FROM contact_stats WHERE company_key = ? AND is_self = 0`).pluck().all(key) as number[]
    ids.forEach((i) => targetIds.set(i, name))
    const people = uniq(ids.map((i) => primaryOf(db, i)))
    const ranked = db.prepare(`SELECT contact_id FROM contact_stats WHERE contact_id IN (SELECT value FROM json_each(?)) ORDER BY CASE tier WHEN 'proximo' THEN 0 WHEN 'conhecido' THEN 1 ELSE 2 END, ${SEN_SQL} DESC, score DESC LIMIT 10`).pluck().all(JSON.stringify(people)) as number[]
    out.push({ company: name, found: true, link: `/companies/${encodeURIComponent(key)}`, people_there: people.length, top: briefs(db, ranked) })
  }
  for (const d of (input.domains ?? []).slice(0, 5)) {
    const dom = d.toLowerCase().replace(/^@/, '')
    const ids = db.prepare(`SELECT DISTINCT contact_id FROM contact_email WHERE lower(email) LIKE ?`).pluck().all(`%@${dom}`) as number[]
    ids.forEach((i) => targetIds.set(i, dom))
    out.push({ domain: dom, people_with_email: briefs(db, uniq(ids.map((i) => primaryOf(db, i))).filter((i) => !isSelf(db, i)).slice(0, 10)) })
  }
  if (!targetIds.size) return { first_degree: out, second_degree: [], note: 'nada na rede com esses nomes; tente variações, ex-empresas, fundos ou o domínio de email' }

  // todos os registros das mesmas pessoas
  const all = db.prepare(`SELECT contact_id, COALESCE(person_id, contact_id) pid FROM contact_stats WHERE COALESCE(person_id, contact_id) IN (SELECT COALESCE(person_id, contact_id) FROM contact_stats WHERE contact_id IN (SELECT value FROM json_each(?)))`).all(JSON.stringify([...targetIds.keys()])) as { contact_id: number; pid: number }[]
  const pidCompany = new Map<number, string>()
  for (const r of all) { const c = targetIds.get(r.contact_id) ?? targetIds.get(r.pid); if (c) pidCompany.set(r.pid, c) }
  const rows = db.prepare(`
    SELECT COALESCE(sb.person_id, sb.contact_id) bridge, COALESCE(st.person_id, st.contact_id) target, t.title, t.source, t.member_count
    FROM thread_member tt
    JOIN thread t ON t.id = tt.thread_id AND t.is_group = 1 AND COALESCE(t.member_count, 10) <= 40
    JOIN thread_member tb ON tb.thread_id = t.id AND tb.contact_id != tt.contact_id AND tb.active = 1
    JOIN contact_stats sb ON sb.contact_id = tb.contact_id AND sb.is_self = 0
    JOIN contact_stats sbp ON sbp.contact_id = COALESCE(sb.person_id, sb.contact_id) AND sbp.tier = 'proximo'
    JOIN contact_stats st ON st.contact_id = tt.contact_id
    WHERE tt.active = 1 AND tt.contact_id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(all.map((r) => r.contact_id))) as { bridge: number; target: number; title: string | null; source: string; member_count: number | null }[]

  const byBridge = new Map<number, Map<number, { via: Set<string>; size: number }>>()
  for (const r of rows) {
    if (r.bridge === r.target || pidCompany.has(r.bridge)) continue
    const m = byBridge.get(r.bridge) ?? new Map()
    const e = m.get(r.target) ?? { via: new Set<string>(), size: 99 }
    e.size = Math.min(e.size, r.member_count ?? 10)
    e.via.add(`${r.source === 'google' ? 'reunião' : 'grupo'} “${r.title ?? 'sem nome'}” (${r.member_count ?? '?'} pessoas)`)
    m.set(r.target, e); byBridge.set(r.bridge, m)
  }
  const bridgeScore = (id: number) => (db.prepare(`SELECT score FROM contact_stats WHERE contact_id = ?`).pluck().get(id) as number | undefined) ?? 0
  const second = [...byBridge.entries()]
    // grupo menor pesa mais; ponte mais próxima de você pesa mais
    .map(([b, m]) => ({ b, m, rank: [...m.values()].reduce((a, e) => a + 1 / Math.sqrt(Math.max(e.size, 2)), 0) * (1 + Math.log1p(bridgeScore(b)) / 3) }))
    .sort((a, z) => z.rank - a.rank).slice(0, 12)
    .map(({ b, m }) => ({
      bridge: briefs(db, [b])[0],
      knows: [...m.entries()].slice(0, 5).map(([t, e]) => ({ ...briefs(db, [t])[0], company_of_interest: pidCompany.get(t), via: [...e.via].slice(0, 3) })),
    }))
  return { first_degree: out, second_degree: second, note: 'segundo grau = seus próximos que estão em grupos pequenos ou reuniões com gente dessas empresas. Grupo menor = laço mais forte.' }
}

const SEN_SQL = `CASE seniority WHEN 'clevel' THEN 6 WHEN 'diretoria' THEN 5 WHEN 'gestao' THEN 4 WHEN 'pleno' THEN 3 WHEN 'junior' THEN 2 WHEN 'estagio' THEN 1 ELSE 0 END`

// ── definições pra API ─────────────────────────────────────────────────────

const enumOf = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${k} (${v})`).join(', ')

export const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'search_people',
    description: `Busca pessoas na rede do usuário. Todos os filtros são opcionais e combinam (E). Use query pra nome, cargo ou empresa em texto livre. Devolve no máximo "limit" pessoas, ordenadas por proximidade, e o total que bateu.
Setores: ${enumOf(SECTORS)}. Subsetores: ${enumOf(SUBSECTORS)}. Funções: ${enumOf(FUNCTIONS)}. Senioridades: ${enumOf(SENIORITY)}.
tier: proximo (vocês conversam), conhecido, periferia, pessoas (proximo+conhecido) ou todos (padrão).
inactive_days: só quem não fala com o usuário há mais de N dias (ex.: 180 pra 6 meses). sort: proximidade (padrão), mais_antigo/mais_recente (última interação), senioridade, mensagens. Use offset pra paginar quando total > limit.`,
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'texto livre: nome, cargo, empresa' },
        tier: { type: 'string', enum: ['proximo', 'conhecido', 'periferia', 'pessoas', 'todos'] },
        sector: { type: 'string', enum: Object.keys(SECTORS) },
        subsector: { type: 'string', enum: Object.keys(SUBSECTORS) },
        function: { type: 'string', enum: Object.keys(FUNCTIONS) },
        seniority: { type: 'string', enum: Object.keys(SENIORITY) },
        company: { type: 'string', description: 'nome da empresa' },
        inactive_days: { type: 'integer' },
        sort: { type: 'string', enum: ['proximidade', 'mais_antigo', 'mais_recente', 'senioridade', 'mensagens'] },
        limit: { type: 'integer', description: 'padrão 15, máximo 60' },
        offset: { type: 'integer' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_person',
    description: 'Dossiê de uma pessoa da rede pelo id: cargo, empresa, proximidade, todos os canais (WhatsApp, iMessage, ligações, LinkedIn, email, agenda, reuniões, Instagram) com volume e datas, grupos e círculos em comum, atividade por mês. Use pra screening e antes de sugerir abordagem.',
    input_schema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'relationship_dynamics',
    description: `Dinâmica da relação com uma pessoa, calculada da conversa privada: quem puxa assunto (conversas separadas por 6 h de silêncio), tempo de resposta de cada um, horários (pico, noite, fim de semana), como cada um escreve (tamanho, perguntas, risadas), tendência recente (30 dias contra os 90 antes), mês a mês e viradas (maior subida e queda), e tudo comparado com as outras relações do usuário na mesma janela (compared_to_others). Use em qualquer pergunta sobre uma relação: "como está minha relação com X", "análise da conversa com Y", "esfriou?", "quem gosta mais de quem". Depois leia trechos dos momentos de virada com read_conversation (before = a data) pra explicar o porquê.`,
    input_schema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'path_to',
    description: 'Como chegar numa pessoa da rede pelo id: se é contato direto, quem pode apresentar (próximos seus na mesma empresa ou em grupos em comum com ela) e colegas dela que você conhece.',
    input_schema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'company_people',
    description: 'Quem o usuário conhece numa empresa (pelo nome), do mais próximo ao mais distante, com quem pode apresentar cada um.',
    input_schema: { type: 'object', properties: { company: { type: 'string' } }, required: ['company'], additionalProperties: false },
  },
  {
    name: 'resolve_person',
    description: 'Reconhece alguém a partir do que o usuário colou: URL do LinkedIn, URL ou @ do Instagram, email, telefone ou nome. Diz se a pessoa está na rede (e quem é). Para email sem match, mostra quem você conhece com o mesmo domínio.',
    input_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
  },
  {
    name: 'bridges',
    description: `Pontes até empresas/organizações. Passe TODAS as organizações ligadas ao alvo (empresa atual, ex-empresas, fundos que investiram, conselhos, faculdade, entidades) e domínios de email. Devolve 1º grau (quem o usuário conhece lá) e 2º grau (próximos do usuário que estão em grupos pequenos ou reuniões com gente de lá, com o grupo como prova). Use sempre que o alvo não for contato direto.`,
    input_schema: {
      type: 'object',
      properties: {
        companies: { type: 'array', items: { type: 'string' }, description: 'até 10 nomes de empresa/organização' },
        domains: { type: 'array', items: { type: 'string' }, description: 'domínios de email, ex.: mercadolivre.com' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'influencers',
    description: `Gente da rede com peso (C-level, sócios, diretoria, gestão) e relação boa o bastante pra pedir favor, ordenada por senioridade × força da relação × recência. Filtre por setor/subsetor/função ou texto. Use pra achar quem tem acesso a decisores de um mercado quando não há ponte direta, e pra "quem é foda na minha rede".`,
    input_schema: {
      type: 'object',
      properties: {
        sector: { type: 'string', enum: Object.keys(SECTORS) },
        subsector: { type: 'string', enum: Object.keys(SUBSECTORS) },
        function: { type: 'string', enum: Object.keys(FUNCTIONS) },
        query: { type: 'string', description: 'texto livre: cargo, empresa' },
        limit: { type: 'integer', description: 'padrão 20, máximo 50' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'search_messages',
    description: `Busca no texto de todas as conversas do usuário no WhatsApp, no direct do Instagram e no iMessage/SMS (privadas e grupos), sem acento nem caixa. Cada termo casa por prefixo ("nubanq" não, mas "nuban" acha Nubank); frase entre espaços vira frase exata; separe alternativas com vírgula ou OR ("ana souza, nubank"). Devolve os trechos com 2 mensagens antes e depois, quem falou e a conversa. person_id restringe ao que a pessoa escreveu ou ao privado com ela.
Use pra: quem já falou de um alvo/empresa (é assim que se descobre que um amigo conhece o CEO), contexto de uma relação, parentesco, o que a empresa do usuário faz.`,
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        person_id: { type: 'integer' },
        since: { type: 'string', description: 'data ISO, ex.: 2026-01-01' },
        limit: { type: 'integer', description: 'padrão 20, máximo 40' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'read_conversation',
    description: 'Lê a conversa em ordem (WhatsApp, direct do Instagram e iMessage/SMS, juntos): o privado com uma pessoa (person_id) ou um grupo pelo nome (chat). Volta as mais recentes; pra ver mais antigas, passe before = oldest da chamada anterior. Use pra entender a relação, preparar reunião ou escrever no tom que o usuário usa com aquela pessoa.',
    input_schema: {
      type: 'object',
      properties: {
        person_id: { type: 'integer' },
        chat: { type: 'string', description: 'nome do grupo' },
        before: { type: 'string', description: 'data ISO' },
        limit: { type: 'integer', description: 'padrão 60, máximo 200' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'merge_people',
    description: 'Junta duas pessoas da rede que são a mesma (dois cadastros da mesma pessoa, ex.: "Leo" do WhatsApp e "Leonardo Fischel" do LinkedIn): viram uma só em todo o app (mapa, perfil, busca), com as mensagens e canais somados. Use quando o usuário pedir ou confirmar que são a mesma pessoa; se só você desconfia, pergunte antes. separate: true desfaz uma junção errada e mantém as duas separadas.',
    input_schema: {
      type: 'object',
      properties: { a: { type: 'integer', description: 'id de uma das pessoas' }, b: { type: 'integer', description: 'id da outra' }, separate: { type: 'boolean' } },
      required: ['a', 'b'],
      additionalProperties: false,
    },
  },
  {
    name: 'remember',
    description: 'Grava um fato durável pra próximas conversas: sobre o usuário (o que a empresa dele faz, objetivos, preferências) ou sobre alguém da rede, com person_id (parentesco, quem a pessoa é de verdade, com quem ela é próxima, ex.: "amigo próximo do CEO da empresa X"). Fatos sobre pessoas aparecem em notes sempre que ela voltar numa ferramenta. Uma frase curta e autossuficiente. Não grave o que já está no perfil ou na memória.',
    input_schema: { type: 'object', properties: { fact: { type: 'string' }, person_id: { type: 'integer', description: 'id da pessoa da rede, se o fato é sobre alguém' } }, required: ['fact'], additionalProperties: false },
  },
  {
    name: 'forget',
    description: 'Apaga um fato da memória pelo id (quando ficou errado ou velho). Pra corrigir, apague e grave o novo.',
    input_schema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'], additionalProperties: false },
  },
]

/** As ferramentas desta conversa: as do banco local e, com o Granola conectado, a das reuniões. */
export const toolsFor = (db: DB): Anthropic.Beta.BetaTool[] => (anyMeetingSource(db) ? [...TOOLS, MEETING_TOOL] : TOOLS)

export const TOOL_LABEL: Record<string, string> = {
  search_people: 'Buscando na rede',
  get_person: 'Lendo o perfil',
  relationship_dynamics: 'Analisando a relação',
  path_to: 'Procurando caminho',
  company_people: 'Vendo quem você conhece na empresa',
  resolve_person: 'Reconhecendo a pessoa',
  bridges: 'Procurando pontes',
  influencers: 'Vendo quem tem peso na rede',
  search_messages: 'Buscando nas conversas',
  read_conversation: 'Lendo a conversa',
  merge_people: 'Juntando as pessoas',
  remember: 'Guardando na memória',
  forget: 'Apagando da memória',
  meeting_notes: 'Lendo as reuniões gravadas',
  web_search: 'Pesquisando na web',
}

export function runTool(db: DB, name: string, input: unknown): unknown {
  const i = (input ?? {}) as Record<string, unknown>
  const id = Number(i.id)
  switch (name) {
    case 'search_people': return searchPeople(db, i as Parameters<typeof searchPeople>[1])
    case 'get_person': if (!Number.isInteger(id)) throw new Error('id inválido'); return getPerson(db, { id })
    case 'path_to': if (!Number.isInteger(id)) throw new Error('id inválido'); return pathTo(db, { id })
    case 'relationship_dynamics': if (!Number.isInteger(id)) throw new Error('id inválido'); return relationship(db, { id })
    case 'company_people': if (typeof i.company !== 'string') throw new Error('company obrigatório'); return companyPeople(db, { company: i.company })
    case 'resolve_person': if (typeof i.text !== 'string') throw new Error('text obrigatório'); return resolvePerson(db, { text: i.text })
    case 'bridges': return bridges(db, { companies: Array.isArray(i.companies) ? i.companies.filter((x): x is string => typeof x === 'string') : [], domains: Array.isArray(i.domains) ? i.domains.filter((x): x is string => typeof x === 'string') : [] })
    case 'influencers': return influencers(db, i as Parameters<typeof influencers>[1])
    case 'search_messages': if (typeof i.query !== 'string') throw new Error('query obrigatório'); return searchMessages(db, { query: i.query, person_id: Number.isInteger(Number(i.person_id)) && i.person_id != null ? Number(i.person_id) : undefined, since: typeof i.since === 'string' ? i.since : undefined, limit: typeof i.limit === 'number' ? i.limit : undefined })
    case 'read_conversation': return readConversation(db, { person_id: Number.isInteger(Number(i.person_id)) && i.person_id != null ? Number(i.person_id) : undefined, chat: typeof i.chat === 'string' ? i.chat : undefined, before: typeof i.before === 'string' ? i.before : undefined, limit: typeof i.limit === 'number' ? i.limit : undefined })
    case 'merge_people': if (!Number.isInteger(Number(i.a)) || !Number.isInteger(Number(i.b))) throw new Error('a e b obrigatórios'); return mergePeople(db, { a: Number(i.a), b: Number(i.b), separate: i.separate === true })
    case 'remember': if (typeof i.fact !== 'string') throw new Error('fact obrigatório'); return { saved: addMemory(db, i.fact, Number.isInteger(Number(i.person_id)) && i.person_id != null ? Number(i.person_id) : undefined) }
    case 'forget': if (!Number.isInteger(id)) throw new Error('id inválido'); return { removed: removeMemory(db, id) }
    // a única que sai do computador (busca no Granola): devolve uma Promise
    case 'meeting_notes': return meetingNotes(db, {
      person_id: Number.isInteger(Number(i.person_id)) && i.person_id != null ? Number(i.person_id) : undefined,
      query: typeof i.query === 'string' ? i.query : undefined,
      meeting_ids: Array.isArray(i.meeting_ids) ? i.meeting_ids.filter((x): x is string => typeof x === 'string') : undefined,
      limit: typeof i.limit === 'number' ? i.limit : undefined,
    })
    default: throw new Error(`ferramenta desconhecida: ${name}`)
  }
}
