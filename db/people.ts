import type Database from 'better-sqlite3'
import { GENERIC_EMAIL } from './logos'

type DB = Database.Database

// Une a mesma pessoa vinda de fontes diferentes (WhatsApp, agenda, LinkedIn).
//
// Política: une logo quando o candidato é o ÚNICO razoável dos dois lados (inclui
// apelido: "Gui Almeida" -> "Guilherme Almeida"), e deixa "separar" à mão. Fica pra
// revisão só o ambíguo de verdade: homônimos, ou nome do perfil do WhatsApp (que a
// pessoa escolheu) que não seja idêntico/contido. Decisões ficam em match_decision.
//
// Saída: contact_stats.person_id aponta pro contato "principal" de cada pessoa.

/** Nome que a pessoa se deu no perfil do WhatsApp (não o salvo por você) só une sozinho acima disso. */
export const AUTO_SCORE = 0.89
/** Acima disso vira candidato pra revisão. */
export const REVIEW_SCORE = 0.7

const PARTICLES = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'di', 'du', 'del', 'van', 'von', 'la', 'le', 'jr', 'junior'])
/** Fontes onde a mesma pessoa pode ter vários registros (um por email). */
const MULTI_RECORD = new Set(['google', 'instagram', 'granola', 'fireflies', 'fathom', 'imessage', 'calls', 'macmail', 'maccal', 'outlook'])
const SOURCE_RANK: Record<string, number> = { whatsapp: 0, vcard: 1, google: 2, linkedin: 3, instagram: 4, granola: 5, calls: 6, imessage: 7, telegram: 8, messenger: 9, macmail: 10, maccal: 11, fireflies: 12, fathom: 13, outlook: 14 }
/** Fontes de convite e email (reuniões gravadas, Mail e Agenda do Mac): o nome vem do convite, um registro por email. */
const INVITE_SOURCES = new Set(['granola', 'fireflies', 'fathom', 'macmail', 'maccal', 'outlook'])
/** Convidado de reunião ou contato de email: nome completo do convite, um registro por email. */
const fromInvite = (r: { source: string; extra_json: string }) => {
  if (INVITE_SOURCES.has(r.source)) return true
  if (r.source !== 'google') return false
  try { return JSON.parse(r.extra_json || '{}').origin !== 'contacts' } catch { return false }
}

export function nameTokens(name: string | null | undefined): string[] {
  if (!name) return []
  return name
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/[\s'-]+/)
    .filter((t) => t.length > 1 && !PARTICLES.has(t) && !/^\d+$/.test(t))
}

function commonPrefix(a: string, b: string) {
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return i
}

export type NameScore = { score: number; reason: string }

/**
 * Compara um nome "de agenda" (WhatsApp/vCard: pode ser apelido) com um nome completo (LinkedIn).
 * `company` ajuda quando a agenda salvou "Guilherme BTG".
 */
export function scoreNames(agenda: string[], full: string[], company: string[] = [], given: ReadonlySet<string> = new Set()): NameScore | null {
  if (agenda.length === 0 || full.length === 0) return null
  const A = agenda, F = full
  // "João Pedro" não tem sobrenome: "pedro" é prenome. Sem sobrenome dos dois lados, nome não basta.
  const surnameish = (t: string) => !given.has(t)
  const aHasSurname = A.slice(1).some(surnameish)
  const fHasSurname = F.slice(1).some(surnameish)
  const firstEq = A[0] === F[0]
  const fullSet = new Set(F), agendaSet = new Set(A)
  const lastEq = A.length >= 2 && A[A.length - 1] === F[F.length - 1]
  if (A.length >= 2 && aHasSurname && A.join(' ') === F.join(' ')) return { score: 0.97, reason: 'nome idêntico' }
  if (A.length >= 2 && aHasSurname && firstEq && A.every((t) => fullSet.has(t))) return { score: 0.93, reason: 'nome contido no nome completo' }
  if (F.length >= 2 && fHasSurname && firstEq && F.every((t) => agendaSet.has(t))) return { score: 0.92, reason: 'nome completo contido no da agenda' }
  // Daqui pra baixo o nome não está contido: qualquer palavra da agenda que não esteja no LinkedIn nem
  // na empresa contradiz ("Gabriel Moura Inteli" não é "Gabriel Antunes" da Inteli; "Maria Clara
  // Ferreira" não é "Maria Eduarda Ferreira"). Palavras curtas ("VC", "jr") não contam.
  const companySet = new Set(company)
  if (A.slice(1).some((t) => t.length >= 4 && !fullSet.has(t) && !companySet.has(t))) return null
  const lastIsSurname = lastEq && surnameish(A[A.length - 1])
  if (firstEq && lastIsSurname) return { score: 0.85, reason: 'mesmo nome e sobrenome' }
  // apelido/diminutivo: "Gui" -> "Guilherme", "Felipinho" ~ "Felipe"
  const nick = !firstEq && (
    (A[0].length >= 3 && F[0].startsWith(A[0])) ||
    (F[0].length >= 3 && A[0].startsWith(F[0])) ||
    commonPrefix(A[0], F[0]) >= 5
  )
  if (nick && lastIsSurname) return { score: 0.78, reason: 'apelido + mesmo sobrenome' }
  if (nick && aHasSurname && A.slice(1).every((t) => fullSet.has(t))) return { score: 0.75, reason: 'apelido + sobrenome' }
  // "Guilherme BTG" + empresa BTG Pactual
  if ((firstEq || nick) && A.length >= 2 && A.slice(1).some((t) => companySet.has(t))) return { score: 0.76, reason: 'nome + empresa' }
  return null
}

type Row = {
  id: number; source: string; source_id: string; display_name: string | null; company: string | null
  extra_json: string; msg_total: number; is_self: number
}

export type LinkResult = { linked: number; persons: number; candidates: number; byMethod: Record<string, number> }

export const contactKey = (source: string, sourceId: string) => `${source}:${sourceId}`
export const pairKey = (a: string, b: string) => (a < b ? [a, b] : [b, a]) as [string, string]

export function linkPeople(db: DB): LinkResult {
  const rows = db.prepare(`
    SELECT c.id, c.source, c.source_id, c.display_name, c.company, c.extra_json, COALESCE(s.msg_total, 0) msg_total, COALESCE(json_extract(c.extra_json, '$.is_self'), 0) = 1 is_self
    FROM contact c LEFT JOIN contact_stats s ON s.contact_id = c.id`).all() as Row[]
  // seus outros emails (pessoal, faculdade) chegam do Google com o SEU nome completo: são você
  const selfTokens = nameTokens(rows.find((r) => r.is_self)?.display_name)
  if (selfTokens.length >= 2) {
    const mark = db.prepare(`UPDATE contact SET extra_json = json_set(extra_json, '$.is_self', json('true')) WHERE id = ?`)
    for (const r of rows) {
      if ((r.source !== 'google' && !INVITE_SOURCES.has(r.source)) || r.is_self) continue
      const t = nameTokens(r.display_name)
      // "Ana Souza" = "Ana Maria Lima Souza" (mesmo primeiro e último nome, o curto contido no longo);
      // parentes ("Paula Souza") têm outro primeiro nome e ficam de fora
      const same = t.join(' ') === selfTokens.join(' ') ||
        (t[0] === selfTokens[0] && t[t.length - 1] === selfTokens[selfTokens.length - 1] && selfTokens.every((x) => t.includes(x)))
      if (same) { mark.run(r.id); r.is_self = 1 }
    }
  }
  const byId = new Map(rows.map((r) => [r.id, r]))
  const keyOf = (r: Row) => contactKey(r.source, r.source_id)
  const idByKey = new Map(rows.map((r) => [keyOf(r), r.id]))

  const decisions = db.prepare(`SELECT a_key, b_key, decision FROM match_decision`).all() as { a_key: string; b_key: string; decision: string }[]
  const rejected = new Set(decisions.filter((d) => d.decision === 'different').map((d) => `${d.a_key}|${d.b_key}`))
  const decided = new Set(decisions.map((d) => `${d.a_key}|${d.b_key}`))
  const isRejected = (a: Row, b: Row) => rejected.has(pairKey(keyOf(a), keyOf(b)).join('|'))

  // ── union-find com travas: uma fonte por pessoa e nenhum par rejeitado ────
  const parent = new Map<number, number>()
  const members = new Map<number, Row[]>()
  for (const r of rows) { parent.set(r.id, r.id); members.set(r.id, [r]) }
  const find = (id: number): number => {
    let x = id
    while (parent.get(x) !== x) x = parent.get(x)!
    parent.set(id, x)
    return x
  }
  const method = new Map<number, { method: string; score: number }>()
  const union = (a: Row, b: Row, how: string, score: number): boolean => {
    if (a.is_self || b.is_self) return false
    const ra = find(a.id), rb = find(b.id)
    if (ra === rb) return false
    const ma = members.get(ra)!, mb = members.get(rb)!
    // uma fonte por pessoa (dois WhatsApp diferentes nunca viram um), exceto Google:
    // cada email é um registro, e a mesma pessoa tem email pessoal e de trabalho.
    // Confirmado por você vale mesmo com fonte repetida (ex.: dois números da mesma pessoa).
    const sourcesA = new Set(ma.map((m) => m.source).filter((x) => !MULTI_RECORD.has(x)))
    if (how !== 'confirmado' && mb.some((m) => sourcesA.has(m.source))) return false
    for (const x of ma) for (const y of mb) if (isRejected(x, y)) return false
    parent.set(rb, ra)
    ma.push(...mb)
    members.delete(rb)
    for (const r of [a, b]) if (!method.has(r.id) || method.get(r.id)!.score < score) method.set(r.id, { method: how, score })
    return true
  }
  const byMethod: Record<string, number> = {}
  const count = (k: string) => { byMethod[k] = (byMethod[k] ?? 0) + 1 }

  // 1) confirmados por você
  for (const d of decisions) {
    if (d.decision !== 'same') continue
    const a = byId.get(idByKey.get(d.a_key) ?? -1), b = byId.get(idByKey.get(d.b_key) ?? -1)
    if (a && b && union(a, b, 'confirmado', 1)) count('confirmado')
  }

  // 2) telefone / email idênticos entre fontes diferentes
  const exact = db.prepare(`
    SELECT DISTINCT a.contact_id a, b.contact_id b, 'telefone' how FROM contact_phone a JOIN contact_phone b ON a.match_key = b.match_key AND a.contact_id < b.contact_id
    WHERE a.match_key IS NOT NULL AND length(a.match_key) >= 8
    UNION SELECT DISTINCT a.contact_id, b.contact_id, 'email' FROM contact_email a JOIN contact_email b ON a.email = b.email AND a.contact_id < b.contact_id`).all() as { a: number; b: number; how: string }[]
  for (const e of exact) {
    const a = byId.get(e.a)!, b = byId.get(e.b)!
    if (a.source !== b.source && union(a, b, e.how, 0.99)) count(e.how)
  }

  // 3) nome: agenda (WhatsApp/vCard com nome) x LinkedIn
  const agendaName = (r: Row): { tokens: string[]; strong: boolean } | null => {
    let extra: Record<string, unknown> = {}
    try { extra = JSON.parse(r.extra_json || '{}') } catch { /* ignora */ }
    if (r.source === 'vcard') return { tokens: nameTokens(r.display_name), strong: true }
    // Google: nome da agenda do Google vale como agenda; nome tirado de email/convite é o que a pessoa se deu
    if (r.source === 'google') return { tokens: nameTokens(r.display_name), strong: extra.origin === 'contacts' }
    if (INVITE_SOURCES.has(r.source)) return { tokens: nameTokens(r.display_name), strong: false }
    // ligação: o nome é o que o iPhone mostrou, tirado da sua agenda
    if (r.source === 'calls') return r.display_name ? { tokens: nameTokens(r.display_name), strong: true } : null
    // Telegram: o nome que você salvou ou o que a pessoa se deu; Messenger: o nome do perfil do Facebook
    if (r.source === 'telegram' || r.source === 'messenger') return { tokens: nameTokens(r.display_name), strong: false }
    if (r.source === 'instagram') {
      // nome da DM ("Fernando Mendes") ou o @ quando parece nome ("fer.mendes" -> fer mendes)
      const name = r.source_id.startsWith('dm:') ? r.display_name : r.display_name !== r.source_id ? r.display_name : r.source_id.replace(/[._]+/g, ' ')
      const tokens = nameTokens(name)
      return tokens.length >= 2 ? { tokens, strong: false } : null
    }
    if (r.source !== 'whatsapp') return null
    // nome salvo na sua agenda vale mais que o nome que a pessoa se deu
    if (typeof extra.saved_name === 'string') return { tokens: nameTokens(extra.saved_name), strong: true }
    if (typeof extra.push_name === 'string') return { tokens: nameTokens(extra.push_name), strong: false }
    return null
  }
  // prenomes conhecidos: "First Name" do LinkedIn + primeiro token de todo nome. Serve pra saber
  // que "pedro" em "João Pedro" é prenome, não sobrenome.
  const givenCount = new Map<string, number>()
  const addGiven = (t: string) => givenCount.set(t, (givenCount.get(t) ?? 0) + 1)
  for (const r of db.prepare(`SELECT first_name FROM contact WHERE source = 'linkedin' AND first_name IS NOT NULL`).pluck().all() as string[]) for (const t of nameTokens(r)) addGiven(t)
  for (const r of rows) { const t = nameTokens(r.display_name)[0]; if (t) addGiven(t) }
  const given = new Set([...givenCount].filter(([, n]) => n >= 2).map(([t]) => t))

  // lado "nome completo": LinkedIn e quem veio de Gmail/Agenda (nome do remetente/convidado)
  const isFullNameSide = (r: Row) => r.source === 'linkedin' || r.source === 'messenger' || fromInvite(r)
  const linkedin = rows.filter((r) => !r.is_self && isFullNameSide(r)).map((r) => ({ r, tokens: nameTokens(r.display_name), company: nameTokens(r.company) })).filter((x) => x.tokens.length)
  const byFirst = new Map<string, typeof linkedin>()
  for (const l of linkedin) {
    const k = l.tokens[0].slice(0, 3)
    if (!byFirst.has(k)) byFirst.set(k, [])
    byFirst.get(k)!.push(l)
  }

  type Cand = { a: Row; b: Row; score: number; reason: string; strong: boolean }
  const cands: Cand[] = []
  for (const r of rows) {
    if (r.is_self) continue
    const an = agendaName(r)
    if (!an || an.tokens.length === 0) continue
    for (const l of byFirst.get(an.tokens[0].slice(0, 3)) ?? []) {
      const s = scoreNames(an.tokens, l.tokens, l.company, given)
      // nome que a pessoa mesma escolheu (push name) nunca une sozinho, a não ser idêntico
      if (s && s.score >= REVIEW_SCORE) cands.push({ a: r, b: l.r, score: s.score, reason: an.strong ? s.reason : `${s.reason} (nome do perfil, não da sua agenda)`, strong: an.strong })
    }
  }
  // Contexto (nunca une sozinho): apelido compatível ("Leo" ~ "Leonardo") + a pessoa da agenda está
  // num grupo com o nome da empresa da outra ("Acme Dev" x founder da Acme / @acme.com).
  // Não lê mensagem: só nome, empresa/domínio e nome dos grupos.
  const seenPair = new Set(cands.map((c) => `${c.a.id}|${c.b.id}`))
  const circlesOf = new Map<number, string[]>()
  for (const r of db.prepare(`SELECT cm.contact_id id, ci.name FROM circle_member cm JOIN circle ci ON ci.id = cm.circle_id WHERE ci.kind = 'grupos'`).all() as { id: number; name: string }[]) {
    if (!circlesOf.has(r.id)) circlesOf.set(r.id, [])
    circlesOf.get(r.id)!.push(r.name)
  }
  const emailsOf = new Map<number, string[]>()
  for (const r of db.prepare(`SELECT contact_id id, email FROM contact_email`).all() as { id: number; email: string }[]) {
    if (!emailsOf.has(r.id)) emailsOf.set(r.id, [])
    emailsOf.get(r.id)!.push(r.email)
  }
  const flatName = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  /** Marcas da empresa da pessoa: nome da empresa e o domínio do email corporativo ("acme"). */
  const companyMarks = (r: Row): string[] => {
    const marks = new Set<string>()
    const c = flatName(r.company ?? '').split(' ')[0]
    if (c && c.length >= 4) marks.add(c)
    for (const e of emailsOf.get(r.id) ?? []) {
      const d = e.split('@')[1]
      if (d && !GENERIC_EMAIL.has(d)) { const label = d.split('.')[0]; if (label.length >= 4) marks.add(label) }
    }
    return [...marks]
  }
  const groupMatch = (circles: string[], marks: string[]) => {
    for (const name of circles) {
      const words = flatName(name).split(' ')
      const compact = words.join('')
      for (const m of marks) if (words.some((w) => w.startsWith(m) || (m.startsWith(w) && w.length >= 4)) || compact.startsWith(m)) return name
    }
    return null
  }
  const pros = rows.filter((r) => !r.is_self && (r.source === 'linkedin' || ((r.source === 'google' || INVITE_SOURCES.has(r.source)) && emailsOf.has(r.id))))
    .map((r) => ({ r, tokens: nameTokens(r.display_name), marks: companyMarks(r) })).filter((x) => x.tokens.length >= 2 && x.marks.length)
  const prosByFirst = new Map<string, typeof pros>()
  for (const x of pros) { const k = x.tokens[0].slice(0, 3); prosByFirst.set(k, [...(prosByFirst.get(k) ?? []), x]) }
  for (const r of rows) {
    if (r.is_self || r.source !== 'whatsapp') continue
    const circles = circlesOf.get(r.id)
    if (!circles?.length) continue
    const an = agendaName(r)
    if (!an?.tokens.length) continue
    const A = an.tokens
    for (const p of prosByFirst.get(A[0].slice(0, 3)) ?? []) {
      const F = p.tokens
      const nick = A[0] === F[0] || (A[0].length >= 3 && F[0].startsWith(A[0])) || commonPrefix(A[0], F[0]) >= 5
      if (!nick) continue
      if (A.slice(1).some((t) => !F.includes(t))) continue // sobrenome da agenda contradiz
      if (seenPair.has(`${r.id}|${p.r.id}`)) continue
      const group = groupMatch(circles, p.marks)
      if (!group) continue
      cands.push({ a: r, b: p.r, score: 0.72, reason: `apelido + está no grupo “${group}”`, strong: false })
      seenPair.add(`${r.id}|${p.r.id}`)
    }
  }

  // Dominância: se uma pessoa tem um par quase certo (>= 0.9), os candidatos bem mais fracos pra ela
  // saem. Ex.: "Antonio Bastos" do LinkedIn bate exato com o seu contato "Antonio Bastos"; o
  // "Antônio" que só batia por apelido + grupo não é ele.
  {
    const bestA = new Map<number, number>(), bestB = new Map<number, number>()
    for (const c of cands) {
      const ka = find(c.a.id), kb = find(c.b.id)
      if (ka === kb) continue
      bestA.set(ka, Math.max(bestA.get(ka) ?? 0, c.score))
      bestB.set(kb, Math.max(bestB.get(kb) ?? 0, c.score))
    }
    const dominated = (best: number | undefined, score: number) => best !== undefined && best >= 0.9 && score <= best - 0.1
    for (let i = cands.length - 1; i >= 0; i--) {
      const c = cands[i]
      // fonte com vários registros por pessoa (Google, Instagram): o outro match melhor pode ser a mesma pessoa
      const bDominated = !MULTI_RECORD.has(c.a.source) && dominated(bestB.get(find(c.b.id)), c.score)
      if (bDominated || dominated(bestA.get(find(c.a.id)), c.score)) cands.splice(i, 1)
    }
  }

  // ambiguidade: só une sozinho se for o único candidato razoável dos dois lados
  // contado por PESSOA: LinkedIn + Google da mesma pessoa não são "dois candidatos"
  // registros do Google com o mesmo nome completo (email pessoal + trabalho) contam como UMA identidade
  const idKey = (r: Row): string => {
    const root = find(r.id)
    if ((members.get(root)?.length ?? 1) > 1) return `c:${root}` // já unido a alguém: a identidade é o grupo
    if (MULTI_RECORD.has(r.source)) {
      const t = nameTokens(r.display_name)
      if (t.length >= 2) return `n:${t.join(' ')}`
    }
    return `c:${find(r.id)}`
  }
  // chaves calculadas UMA vez, antes de qualquer união (depois a raiz do grupo muda)
  const keyA = new Map<Cand, string>(), keyB = new Map<Cand, string>()
  const perA = new Map<string, Set<string>>(), perB = new Map<string, Set<string>>()
  for (const c of cands) {
    if (find(c.a.id) === find(c.b.id)) continue // já são a mesma pessoa (ex.: Google + LinkedIn unidos por email)
    const ka = idKey(c.a), kb = idKey(c.b)
    keyA.set(c, ka)
    keyB.set(c, kb)
    if (ka === kb) continue
    // ambiguidade é por fonte: um WhatsApp e um Instagram com o mesmo nome podem ir os dois pro mesmo
    // LinkedIn (cada fonte entra uma vez na pessoa); dois WhatsApp disputando o mesmo LinkedIn, não
    perA.set(`${ka}|${c.b.source}`, (perA.get(`${ka}|${c.b.source}`) ?? new Set()).add(kb))
    // registro extra fraco da mesma fonte (o @ "fer.mendes" ao lado da DM "Fernando Mendes") não deixa o outro lado ambíguo
    if (MULTI_RECORD.has(c.a.source) && c.score < AUTO_SCORE) continue
    perB.set(`${kb}|${c.a.source}`, (perB.get(`${kb}|${c.a.source}`) ?? new Set()).add(ka))
  }
  cands.sort((x, y) => y.score - x.score || x.a.id - y.a.id || x.b.id - y.b.id)
  const pending: Cand[] = []
  for (const c of cands) {
    if (isRejected(c.a, c.b) || find(c.a.id) === find(c.b.id)) continue
    const ka = keyA.get(c), kb = keyB.get(c)
    const unique = !!ka && !!kb && ka !== kb && perA.get(`${ka}|${c.b.source}`)?.size === 1 && (perB.get(`${kb}|${c.a.source}`)?.size ?? 1) === 1
    if (unique && (c.strong || c.score >= AUTO_SCORE)) {
      if (union(c.a, c.b, 'nome', c.score)) { count('nome'); continue }
    }
    pending.push(unique ? c : { ...c, reason: `${c.reason} · há outros candidatos` })
  }

  // ── grava ────────────────────────────────────────────────────────────────
  const primaryOf = new Map<number, number>()
  for (const [root, ms] of members) {
    const primary = [...ms].sort((x, y) => (SOURCE_RANK[x.source] ?? 9) - (SOURCE_RANK[y.source] ?? 9) || y.msg_total - x.msg_total || x.id - y.id)[0]
    for (const m of ms) primaryOf.set(m.id, primary.id)
    void root
  }
  const upd = db.prepare(`UPDATE contact_stats SET person_id = ?, link_method = ?, link_score = ? WHERE contact_id = ?`)
  db.exec(`DELETE FROM match_candidate`)
  const insCand = db.prepare(`INSERT OR IGNORE INTO match_candidate(a_id, b_id, score, reason) VALUES (?, ?, ?, ?)`)
  let linked = 0
  for (const r of rows) {
    const p = primaryOf.get(r.id)!
    const m = p !== r.id || (members.get(find(r.id))?.length ?? 1) > 1 ? method.get(r.id) : undefined
    if (p !== r.id) linked++
    upd.run(p, m?.method ?? null, m?.score ?? null, r.id)
  }
  let candidates = 0
  const shown = new Set<string>()
  for (const c of pending) {
    if (find(c.a.id) === find(c.b.id)) continue // já unidos por outro caminho
    const pairOfPeople = `${find(c.a.id)}|${find(c.b.id)}`
    if (shown.has(pairOfPeople)) continue // mesma dupla de pessoas por outro registro
    shown.add(pairOfPeople)
    if (decided.has(pairKey(keyOf(c.a), keyOf(c.b)).join('|'))) continue
    // pessoa já tem LinkedIn unido: não sugere outro
    if (members.get(find(c.a.id))!.some((m) => m.source === 'linkedin')) continue
    if (!MULTI_RECORD.has(c.a.source) && members.get(find(c.b.id))!.some((m) => m.source === c.a.source)) continue
    insCand.run(c.a.id, c.b.id, c.score, c.reason)
    candidates++
  }
  return { linked, persons: members.size, candidates, byMethod }
}

/** Soma as estatísticas de cada pessoa no contato principal (o resto fica escondido nas listas). */
export function aggregatePeople(db: DB) {
  db.exec(`
    UPDATE contact_stats SET sources = json_array((SELECT CASE WHEN x.source = 'vcard' AND json_extract(x.extra_json, '$.origin') = 'instagram_sync' THEN 'agenda' ELSE x.source END FROM contact x WHERE x.id = contact_stats.contact_id)),
      photo_id = CASE WHEN (SELECT json_extract(extra_json, '$.photo') FROM contact WHERE id = contact_stats.contact_id) IS NOT NULL THEN contact_id END,
      company = (SELECT company FROM contact WHERE id = contact_stats.contact_id),
      position = (SELECT position FROM contact WHERE id = contact_stats.contact_id);

    WITH grp AS (
      SELECT s.person_id pid, sum(s.msg_total) mt, sum(s.msg_out) mo, sum(s.msg_in) mi, min(s.first_interaction) fi, max(s.last_interaction) li,
             sum(s.thread_count) tc, sum(s.group_count) gc,
             group_concat(s.phones, ' ') ph, group_concat(s.emails, ' ') em, group_concat(s.search, ' ') se,
             json_group_array(DISTINCT CASE WHEN c.source = 'vcard' AND json_extract(c.extra_json, '$.origin') = 'instagram_sync' THEN 'agenda' ELSE c.source END) src,
             (SELECT x.company FROM contact x JOIN contact_stats xs ON xs.contact_id = x.id WHERE xs.person_id = s.person_id AND x.company IS NOT NULL ORDER BY x.source = 'linkedin' DESC LIMIT 1) co,
             (SELECT x.position FROM contact x JOIN contact_stats xs ON xs.contact_id = x.id WHERE xs.person_id = s.person_id AND x.position IS NOT NULL ORDER BY x.source = 'linkedin' DESC LIMIT 1) po,
             (SELECT x.id FROM contact x JOIN contact_stats xs ON xs.contact_id = x.id WHERE xs.person_id = s.person_id AND json_extract(x.extra_json, '$.photo') IS NOT NULL
              ORDER BY CASE x.source WHEN 'vcard' THEN 0 WHEN 'whatsapp' THEN 1 ELSE 2 END LIMIT 1) ph_id
      FROM contact_stats s JOIN contact c ON c.id = s.contact_id
      WHERE s.person_id IS NOT NULL GROUP BY s.person_id HAVING count(*) > 1
    )
    UPDATE contact_stats SET msg_total = grp.mt, msg_out = grp.mo, msg_in = grp.mi, first_interaction = grp.fi, last_interaction = grp.li,
      thread_count = grp.tc, group_count = grp.gc, phones = grp.ph, emails = grp.em, search = grp.se, sources = grp.src,
      company = grp.co, position = grp.po, photo_id = grp.ph_id
    FROM grp WHERE contact_stats.contact_id = grp.pid;
  `)
}
