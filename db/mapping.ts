import type Database from 'better-sqlite3'

type DB = Database.Database

// Mapeamento: camadas de proximidade (tier) e círculos. Tudo derivado, sem IA:
// sai de quem fala com quem e de quem está em quais grupos. Recriado do zero a
// cada import; as edições do usuário (circle_label) ficam em tabela separada.

/** Acima disso um grupo é "comunidade" (evento, condomínio, turma gigante), não círculo. */
export const SMALL_GROUP_MAX = 60
/** Um círculo é um grupo real. Dois grupos só se fundem quando são praticamente o mesmo grupo
 *  (mesmas pessoas: grupo recriado, duplicado), pra um círculo nunca mostrar quem não está nele
 *  nem esconder um grupo dentro de outro maior. Grupos grandes toleram 1 diferença a cada 10,
 *  nos dois sentidos. Vale pra TODO par de grupos do círculo (complete linkage). */
export const MERGE_MAX_DIFF = 0.1
/** ...e os dois grupos dividem pelo menos 3 pessoas. */
export const MERGE_MIN_SHARED = 3
/** Trava contra fusão em cadeia que vira um bolo gigante. */
export const CIRCLE_MAX = 150

export type Tier = 'proximo' | 'conhecido' | 'periferia'

const PHONE_LIKE = /^[+\d\s().-]+$/

/** Nome de verdade: não é vazio, telefone nem JID. */
export function isNamed(name: string | null | undefined): boolean {
  if (!name) return false
  const n = name.trim()
  return n.length > 0 && !PHONE_LIKE.test(n) && !n.includes('@')
}

export function normalizeCompany(c: string | null | undefined): string | null {
  if (!c) return null
  const n = c
    .split(/\s[-–|·]\s/)[0]
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[,.]/g, ' ')
    .replace(/\b(ltda|s ?a|inc|llc|ltd|me|eireli|group|grupo|brasil|brazil)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return n.length >= 2 ? n : null
}

function recencyBoost(iso: string | null, now: number): number {
  if (!iso) return 0
  const days = (now - Date.parse(iso)) / 86400e3
  if (days <= 30) return 20
  if (days <= 90) return 10
  if (days <= 365) return 3
  return 0
}

/** Union-find guardando, por raiz, os membros e os grupos do componente. */
class Components {
  parent = new Map<number, number>()
  members = new Map<number, Set<number>>()
  groups = new Map<number, number[]>()
  add(id: number, members: Iterable<number>) {
    this.parent.set(id, id)
    this.members.set(id, new Set(members))
    this.groups.set(id, [id])
  }
  find(id: number): number {
    let r = id
    while (this.parent.get(r) !== r) r = this.parent.get(r)!
    this.parent.set(id, r)
    return r
  }
  /** Funde se todo par de grupos entre os dois lados passar em `similar` e o resultado couber em `max`. */
  union(a: number, b: number, similar: (ga: number, gb: number) => boolean, max: number): boolean {
    const ra = this.find(a), rb = this.find(b)
    if (ra === rb) return false
    const ga = this.groups.get(ra)!, gb = this.groups.get(rb)!
    for (const x of ga) for (const y of gb) if (!similar(x, y)) return false
    const ma = this.members.get(ra)!, mb = this.members.get(rb)!
    let size = ma.size
    for (const m of mb) if (!ma.has(m)) size++
    if (size > max) return false
    const [big, small] = ma.size >= mb.size ? [ra, rb] : [rb, ra]
    const target = this.members.get(big)!
    for (const m of this.members.get(small)!) target.add(m)
    this.members.delete(small)
    this.groups.get(big)!.push(...this.groups.get(small)!)
    this.groups.delete(small)
    this.parent.set(small, big)
    return true
  }
}

type ContactRow = {
  id: number; source: string; display_name: string | null; company: string | null; connected_on: string | null
  extra_json: string; msg_total: number; msg_out: number; msg_in: number; last_interaction: string | null; person_id: number
}
type GroupRow = { id: number; source_thread_id: string; source: string; title: string | null; members: number }

type CircleDraft = {
  key: string; kind: 'grupos' | 'empresa' | 'comunidade'; autoName: string
  threads: number[]; members: Map<number, { weight: number; msgs: number }>
  msgTotal: number; msgOut: number; last: string | null
}

export function rebuildMap(db: DB, now = Date.now()) {
  // ── carga ────────────────────────────────────────────────────────────────
  const contacts = db.prepare(`
    SELECT c.id, c.source, c.display_name, c.company, c.connected_on, c.extra_json,
           COALESCE(s.msg_total, 0) msg_total, COALESCE(s.msg_out, 0) msg_out, COALESCE(s.msg_in, 0) msg_in, s.last_interaction, COALESCE(s.person_id, c.id) person_id
    FROM contact c LEFT JOIN contact_stats s ON s.contact_id = c.id`).all() as ContactRow[]
  const byId = new Map(contacts.map((c) => [c.id, c]))
  // Pessoa unificada (db/people.ts): tudo abaixo trabalha com o contato principal.
  const canon = (id: number) => byId.get(id)?.person_id ?? id
  const cluster = new Map<number, ContactRow[]>()
  for (const c of contacts) {
    const p = canon(c.id)
    if (!cluster.has(p)) cluster.set(p, [])
    cluster.get(p)!.push(c)
  }

  const groups = db.prepare(`
    SELECT t.id, t.source, t.source_thread_id, t.title,
           COALESCE(t.member_count, (SELECT count(*) FROM thread_member tm WHERE tm.thread_id = t.id AND tm.active = 1)) members
    FROM thread t WHERE t.is_group = 1`).all() as GroupRow[]
  const groupById = new Map(groups.map((g) => [g.id, g]))

  const membersOf = new Map<number, number[]>()
  for (const r of db.prepare(`SELECT tm.thread_id, tm.contact_id FROM thread_member tm JOIN thread t ON t.id = tm.thread_id AND t.is_group = 1 WHERE tm.active = 1`).iterate() as Iterable<{ thread_id: number; contact_id: number }>) {
    if (!membersOf.has(r.thread_id)) membersOf.set(r.thread_id, [])
    const id = canon(r.contact_id)
    const list = membersOf.get(r.thread_id)!
    if (!list.includes(id)) list.push(id)
  }

  // mensagens de cada pessoa em cada grupo
  const msgsIn = new Map<number, Map<number, number>>() // thread -> contact -> n
  const groupMsgsByContact = new Map<number, number>()
  for (const r of db.prepare(`
    SELECT i.thread_id, i.contact_id, count(*) n FROM interaction i JOIN thread t ON t.id = i.thread_id AND t.is_group = 1
    WHERE i.contact_id IS NOT NULL GROUP BY 1, 2`).iterate() as Iterable<{ thread_id: number; contact_id: number; n: number }>) {
    if (!msgsIn.has(r.thread_id)) msgsIn.set(r.thread_id, new Map())
    const id = canon(r.contact_id)
    const m = msgsIn.get(r.thread_id)!
    m.set(id, (m.get(id) ?? 0) + r.n)
    groupMsgsByContact.set(id, (groupMsgsByContact.get(id) ?? 0) + r.n)
  }
  const threadStats = new Map<number, { total: number; out: number; last: string | null }>()
  for (const r of db.prepare(`SELECT thread_id, count(*) total, sum(direction = 'out') out, max(timestamp) last FROM interaction WHERE thread_id IS NOT NULL GROUP BY thread_id`).iterate() as Iterable<{ thread_id: number; total: number; out: number; last: string | null }>) {
    threadStats.set(r.thread_id, r)
  }

  const small = groups.filter((g) => g.members <= SMALL_GROUP_MAX && (membersOf.get(g.id)?.length ?? 0) > 0)
  const big = groups.filter((g) => g.members > SMALL_GROUP_MAX)

  // ── tiers ────────────────────────────────────────────────────────────────
  const smallGroupsByContact = new Map<number, number>()
  for (const g of small) for (const c of membersOf.get(g.id)!) smallGroupsByContact.set(c, (smallGroupsByContact.get(c) ?? 0) + 1)

  // reunião (na agenda ou gravada no Granola) e ligação atendida são encontro de verdade (valem como resposta)
  const meetings = new Map((db.prepare(`SELECT COALESCE(s.person_id, i.contact_id) pid, count(*) n FROM interaction i JOIN contact_stats s ON s.contact_id = i.contact_id WHERE i.ext_id LIKE 'cal:%' OR i.source IN ('granola', 'fireflies', 'fathom') OR i.ext_id LIKE 'call:%' GROUP BY pid`).all() as { pid: number; n: number }[]).map((r) => [r.pid, r.n]))
  const tierOf = new Map<number, { tier: Tier; score: number; named: boolean; groupMsgs: number; smallGroups: number }>()
  const selfIds = new Set<number>()
  for (const [primary, rowsOf] of cluster) {
    const c = byId.get(primary)!
    const extras = rowsOf.map((r) => {
      try { return JSON.parse(r.extra_json || '{}') as Record<string, unknown> } catch { return {} } // extra quebrado não derruba o mapa
    })
    if (extras.some((e) => e.is_self === true)) {
      selfIds.add(c.id)
      tierOf.set(c.id, { tier: 'periferia', score: 0, named: isNamed(c.display_name), groupMsgs: 0, smallGroups: 0 })
      continue
    }
    // qualquer fonte da pessoa conta: nome no LinkedIn + grupo no WhatsApp = conhecido
    const named = rowsOf.some((r) => isNamed(r.display_name))
    const groupMsgs = groupMsgsByContact.get(c.id) ?? 0
    const smallGroups = smallGroupsByContact.get(c.id) ?? 0
    const inAgenda = rowsOf.some((r, i) => r.source === 'vcard' || (r.source === 'google' && extras[i].origin === 'contacts') || !!extras[i].saved_name || !!r.connected_on || extras[i].mutual === true)
    let tier: Tier = 'periferia'
    // próximo = conversa de verdade: você mandou E a pessoa respondeu (DM fria sem resposta não conta)
    if (c.msg_out > 0 && (c.msg_in > 0 || (meetings.get(c.id) ?? 0) > 0)) tier = 'proximo'
    else if (named && (inAgenda || smallGroups > 0 || groupMsgs > 0 || c.msg_total > 0)) tier = 'conhecido'
    const score =
      c.msg_out * 3 + (c.msg_total - c.msg_out) + groupMsgs * 0.5 + smallGroups * 2 +
      (inAgenda ? 5 : 0) + (named ? 1 : 0) + recencyBoost(c.last_interaction, now)
    tierOf.set(c.id, { tier, score, named, groupMsgs, smallGroups })
  }
  const known = (id: number) => (tierOf.get(id)?.tier ?? 'periferia') !== 'periferia'

  // ── círculos de grupos pequenos ──────────────────────────────────────────
  const comps = new Components()
  for (const g of small) comps.add(g.id, membersOf.get(g.id)!)
  const shared = new Map<string, number>() // "a|b" -> pessoas em comum
  const groupsOfContact = new Map<number, number[]>()
  for (const g of small) for (const c of membersOf.get(g.id)!) {
    if (!groupsOfContact.has(c)) groupsOfContact.set(c, [])
    groupsOfContact.get(c)!.push(g.id)
  }
  for (const gs of groupsOfContact.values()) {
    if (gs.length < 2 || gs.length > 80) continue // alguém em 80+ grupos pequenos não diz nada sobre afinidade
    for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) {
      const k = gs[i] < gs[j] ? `${gs[i]}|${gs[j]}` : `${gs[j]}|${gs[i]}`
      shared.set(k, (shared.get(k) ?? 0) + 1)
    }
  }
  const pairs = [...shared.entries()]
    .map(([k, n]) => {
      const [a, b] = k.split('|').map(Number)
      const la = membersOf.get(a)!.length, lb = membersOf.get(b)!.length
      const jaccard = n / (la + lb - n)
      const diff = Math.max(la, lb) - n // quem está num e não no outro, pelo lado maior
      return { a, b, n, jaccard, diff, larger: Math.max(la, lb) }
    })
    .filter((p) => p.n >= MERGE_MIN_SHARED && p.diff <= Math.floor(p.larger * MERGE_MAX_DIFF))
    .sort((x, y) => y.jaccard - x.jaccard || y.n - x.n || x.a - y.a || x.b - y.b)
  const similarPair = new Set(pairs.map((p) => `${p.a}|${p.b}`))
  const similar = (x: number, y: number) => similarPair.has(x < y ? `${x}|${y}` : `${y}|${x}`)
  let merged = 0
  for (const p of pairs) if (comps.union(p.a, p.b, similar, CIRCLE_MAX)) merged++

  const drafts: CircleDraft[] = []
  const threadsByRoot = new Map<number, number[]>()
  for (const g of small) {
    const r = comps.find(g.id)
    if (!threadsByRoot.has(r)) threadsByRoot.set(r, [])
    threadsByRoot.get(r)!.push(g.id)
  }
  const draftFromThreads = (kind: CircleDraft['kind'], prefix: string, threads: number[]): CircleDraft => {
    const gs = threads.map((t) => groupById.get(t)!)
    // chave estável: o maior grupo (empate: menor id externo)
    const anchor = [...gs].sort((a, b) => b.members - a.members || a.source_thread_id.localeCompare(b.source_thread_id))[0]
    // nome: título com palavras ("Aniversário da Bia" ganha de "16/06"), depois o mais movimentado
    const wordy = (t: string | null) => ((t ?? '').match(/\p{L}/gu)?.length ?? 0) >= 3 ? 1 : 0
    const named = [...gs].sort((a, b) =>
      wordy(b.title) - wordy(a.title) || (threadStats.get(b.id)?.total ?? 0) - (threadStats.get(a.id)?.total ?? 0) || b.members - a.members)
    const autoName = named.find((g) => g.title?.trim())?.title?.trim() ?? 'Grupo sem nome'
    const members = new Map<number, { weight: number; msgs: number }>()
    let msgTotal = 0, msgOut = 0, last: string | null = null
    for (const g of gs) {
      const st = threadStats.get(g.id)
      msgTotal += st?.total ?? 0
      msgOut += st?.out ?? 0
      if (st?.last && (!last || st.last > last)) last = st.last
      for (const c of membersOf.get(g.id) ?? []) {
        if (selfIds.has(c)) continue
        const m = members.get(c) ?? { weight: 0, msgs: 0 }
        const n = msgsIn.get(g.id)?.get(c) ?? 0
        m.msgs += n
        m.weight += 2 + n
        members.set(c, m)
      }
    }
    return { key: `${prefix}:${anchor.source}:${anchor.source_thread_id}`, kind, autoName, threads, members, msgTotal, msgOut, last }
  }
  for (const threads of threadsByRoot.values()) drafts.push(draftFromThreads('grupos', 'g', threads))
  for (const g of big) drafts.push(draftFromThreads('comunidade', 'c', [g.id]))

  // ── círculos por empresa ─────────────────────────────────────────────────
  const byCompany = new Map<string, { names: Map<string, number>; ids: Set<number> }>()
  for (const c of contacts) {
    if (selfIds.has(canon(c.id))) continue
    const k = normalizeCompany(c.company)
    if (!k) continue
    const e = byCompany.get(k) ?? { names: new Map(), ids: new Set() }
    const original = c.company!.split(/\s[-–|·]\s/)[0].trim()
    e.names.set(original, (e.names.get(original) ?? 0) + 1)
    e.ids.add(canon(c.id))
    byCompany.set(k, e)
  }
  for (const [k, e] of byCompany) {
    if (e.ids.size < 2) continue
    const autoName = [...e.names.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]
    const members = new Map<number, { weight: number; msgs: number }>()
    let last: string | null = null
    for (const id of e.ids) {
      const c = byId.get(id)!
      members.set(id, { weight: 1 + c.msg_total, msgs: c.msg_total })
      if (c.last_interaction && (!last || c.last_interaction > last)) last = c.last_interaction
    }
    drafts.push({ key: `e:${k}`, kind: 'empresa', autoName, threads: [], members, msgTotal: 0, msgOut: 0, last })
  }

  // ── grava ────────────────────────────────────────────────────────────────
  const labels = new Map((db.prepare(`SELECT key, name, hidden FROM circle_label`).all() as { key: string; name: string | null; hidden: number }[]).map((l) => [l.key, l]))
  const write = db.transaction(() => {
    db.exec(`DELETE FROM circle_member; DELETE FROM circle_thread; DELETE FROM circle;`)
    const insCircle = db.prepare(`INSERT INTO circle(key, kind, name, auto_name, size, known_size, msg_total, msg_out, last_interaction, score)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
    const insThread = db.prepare(`INSERT OR IGNORE INTO circle_thread(circle_id, thread_id) VALUES (?, ?)`)
    const insMember = db.prepare(`INSERT OR IGNORE INTO circle_member(circle_id, contact_id, weight, msgs) VALUES (?, ?, ?, ?)`)

    // por pessoa: círculos ordenados por peso (comunidade só entra se não houver outro)
    const personCircles = new Map<number, { key: string; name: string; kind: string; weight: number }[]>()
    for (const d of drafts) {
      const label = labels.get(d.key)
      const name = label?.name?.trim() || d.autoName
      const knownSize = [...d.members.keys()].filter(known).length
      const score = d.msgOut * 3 + d.msgTotal * 0.2 + knownSize * 1 + recencyBoost(d.last, now) * (d.kind === 'comunidade' ? 0.2 : 1)
      const { id } = insCircle.get(d.key, d.kind, name, d.autoName, d.members.size, knownSize, d.msgTotal, d.msgOut, d.last, score) as { id: number }
      for (const t of d.threads) insThread.run(id, t)
      for (const [cid, m] of d.members) {
        const w = m.weight + (tierOf.get(cid)?.tier === 'proximo' ? 5 : 0)
        insMember.run(id, cid, w, m.msgs)
        if (label?.hidden) continue
        if (!personCircles.has(cid)) personCircles.set(cid, [])
        personCircles.get(cid)!.push({ key: d.key, name, kind: d.kind, weight: d.kind === 'comunidade' ? w * 0.01 : w })
      }
    }

    const upd = db.prepare(`UPDATE contact_stats SET tier = ?, score = ?, group_msgs = ?, small_groups = ?, named = ?, is_self = ?, circles = ?, primary_circle_key = ?,
      search = COALESCE(search, '') || ' ' || kith_fold(COALESCE(?, '')) WHERE contact_id = ?`)
    for (const c of contacts) {
      const t = tierOf.get(canon(c.id))!
      const cs = (personCircles.get(canon(c.id)) ?? []).sort((a, b) => b.weight - a.weight)
      const top = cs.filter((x) => x.kind !== 'comunidade').slice(0, 3)
      const display = (top.length ? top : cs.slice(0, 1)).map((x) => x.name)
      upd.run(t.tier, Math.round(t.score * 10) / 10, t.groupMsgs, t.smallGroups, t.named ? 1 : 0, selfIds.has(c.id) ? 1 : 0,
        display.length ? JSON.stringify(display) : null, top[0]?.key ?? null, cs.map((x) => x.name).join(' '), c.id)
    }
  })
  write()
  return { circles: drafts.length, small: small.length, big: big.length, merged }
}
