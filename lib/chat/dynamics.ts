import type { DB } from '../../db'

// Dinâmica de uma relação, calculada no Mac a partir da conversa privada (WhatsApp, direct do Instagram, LinkedIn):
// quem puxa assunto, quem responde rápido, quando vocês falam, como cada um escreve e se esfriou ou esquentou.
// Sempre com um ponto de comparação: as outras relações próximas do usuário (mesma janela) e o período anterior.
// Só números e datas saem daqui (pra IA e pros cartões do chat); o texto das mensagens só entra nas contagens.

const HOUR = 3600_000
const DAY = 24 * HOUR
/** Silêncio que separa uma conversa da outra: quem manda a primeira depois disso "puxou assunto". */
const NEW_CONVERSATION_GAP = 6 * HOUR
/** Resposta só conta se vier antes disso (depois, é outra conversa). */
const MAX_REPLY_GAP = 12 * HOUR
const LAUGH = /(k{3,}|\bkk+\b|\b(?:ha){2,}|\bhe(?:he)+|\brs+\b|😂|🤣|😆|😅)/i

export type Msg = { t: number; you: boolean; len: number | null; q: boolean; laugh: boolean }

const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : null)
const round = (n: number | null, d = 1) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d)
const monthKey = (t: number) => new Date(t).toISOString().slice(0, 7)

/** Conversas (separadas por 6 h de silêncio) e quem puxou cada uma. */
export function initiative(msgs: Msg[]) {
  let you = 0, them = 0
  msgs.forEach((m, i) => {
    if (i > 0 && m.t - msgs[i - 1].t < NEW_CONVERSATION_GAP) return
    if (m.you) you++; else them++
  })
  return { conversations: you + them, you_started: you, they_started: them, you_start_share: pct(you, you + them) }
}

/** Quanto cada um demora pra responder quando o outro puxa assunto (minutos). No meio da conversa todo mundo
 *  responde em segundos, então só a primeira resposta de cada conversa diz alguma coisa. */
export function replies(msgs: Msg[]) {
  const firstYours: number[] = [], firstTheirs: number[] = []
  msgs.forEach((m, i) => {
    if (i > 0 && m.t - msgs[i - 1].t < NEW_CONVERSATION_GAP) return
    const reply = msgs.slice(i + 1).find((x) => x.you !== m.you)
    if (!reply || reply.t - m.t > MAX_REPLY_GAP) return
    ;(reply.you ? firstYours : firstTheirs).push((reply.t - m.t) / 60_000)
  })
  const within1h = (xs: number[]) => pct(xs.filter((x) => x <= 60).length, xs.length)
  return {
    your_first_reply_median_min: round(median(firstYours)), their_first_reply_median_min: round(median(firstTheirs)),
    you_answer_within_1h: within1h(firstYours), they_answer_within_1h: within1h(firstTheirs),
    samples: { yours: firstYours.length, theirs: firstTheirs.length },
  }
}

/** Quando vocês falam: horas de pico, noite (22h–6h) e fim de semana, no fuso do Mac. */
export function timing(msgs: Msg[]) {
  const byHour = Array.from({ length: 24 }, () => 0)
  let weekend = 0
  for (const m of msgs) {
    const d = new Date(m.t)
    byHour[d.getHours()]++
    if (d.getDay() === 0 || d.getDay() === 6) weekend++
  }
  const night = [22, 23, 0, 1, 2, 3, 4, 5].reduce((n, h) => n + byHour[h], 0)
  const peak = byHour.map((n, h) => ({ h, n })).sort((a, b) => b.n - a.n).slice(0, 3).map((x) => x.h).sort((a, b) => a - b)
  return { by_hour: byHour, peak_hours: peak, night_share: pct(night, msgs.length), weekend_share: pct(weekend, msgs.length) }
}

/** Como cada um escreve (só mensagens com texto): tamanho, perguntas e risadas. */
export function style(msgs: Msg[]) {
  const side = (you: boolean) => {
    const xs = msgs.filter((m) => m.you === you && m.len != null)
    if (xs.length < 30) return null
    return {
      avg_chars: Math.round(xs.reduce((n, m) => n + (m.len ?? 0), 0) / xs.length),
      question_rate: pct(xs.filter((m) => m.q).length, xs.length),
      laugh_rate: pct(xs.filter((m) => m.laugh).length, xs.length),
      texts: xs.length,
    }
  }
  return { you: side(true), them: side(false) }
}

/** Ritmo recente: últimos 30 dias contra os 90 antes deles, semanas ativas e o maior silêncio do ano. */
export function trend(msgs: Msg[], now: number) {
  const last30 = msgs.filter((m) => m.t > now - 30 * DAY).length
  const prev90 = msgs.filter((m) => m.t <= now - 30 * DAY && m.t > now - 120 * DAY).length
  const perDay30 = last30 / 30, perDay90 = prev90 / 90
  const year = msgs.filter((m) => m.t > now - 365 * DAY)
  const weeks = new Set(msgs.filter((m) => m.t > now - 26 * 7 * DAY).map((m) => Math.floor((now - m.t) / (7 * DAY))))
  let longest = 0
  for (let i = 1; i < year.length; i++) longest = Math.max(longest, year[i].t - year[i - 1].t)
  const sinceLast = msgs.length ? now - msgs[msgs.length - 1].t : null
  if (sinceLast != null) longest = Math.max(longest, sinceLast)
  return {
    per_day_last_30: round(perDay30), per_day_prev_90: round(perDay90),
    change_vs_prev_pct: perDay90 ? Math.round((perDay30 / perDay90 - 1) * 100) : null,
    weeks_active_last_26: weeks.size,
    longest_silence_days_last_year: Math.round(longest / DAY),
    days_since_last: sinceLast == null ? null : Math.floor(sinceLast / DAY),
  }
}

/** Mensagens por mês (os últimos n meses, inclusive os vazios) e os momentos de virada. */
export function months(msgs: Msg[], now: number, n = 18) {
  const end = new Date(now)
  const keys = Array.from({ length: n }, (_, i) => new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - (n - 1 - i), 1)).toISOString().slice(0, 7))
  const by = new Map<string, { you: number; them: number }>()
  for (const m of msgs) {
    const r = by.get(monthKey(m.t)) ?? { you: 0, them: 0 }
    if (m.you) r.you++; else r.them++
    by.set(monthKey(m.t), r)
  }
  const series = keys.map((m) => ({ m, ...(by.get(m) ?? { you: 0, them: 0 }) }))
  // viradas na história toda (não só nos 18 meses): mês mais cheio, maior subida e maior queda de um mês pro outro
  const all = [...by.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([m, r]) => ({ m, n: r.you + r.them }))
  const busiest = all.reduce((b, x) => (!b || x.n > b.n ? x : b), null as { m: string; n: number } | null)
  type Turn = { from: string; to: string; x: number }
  let rise: Turn | null = null
  let drop: Turn | null = null
  for (let i = 1; i < all.length; i++) {
    const a = all[i - 1], b = all[i]
    if (a.n >= 20 && b.n / a.n >= 2 && (!rise || b.n / a.n > rise.x)) rise = { from: a.m, to: b.m, x: round(b.n / a.n) as number }
    if (a.n >= 50 && b.n / a.n <= 0.5 && (!drop || b.n / a.n < drop.x)) drop = { from: a.m, to: b.m, x: round(b.n / a.n, 2) as number }
  }
  return { by_month: series, busiest_month: busiest, biggest_rise: rise, biggest_drop: drop }
}

// ── leitura do banco ─────────────────────────────────────────────────────────

/** Todos os registros da pessoa (WhatsApp, Instagram, LinkedIn...) unificados. */
const contactIds = (db: DB, id: number) =>
  db.prepare(`SELECT contact_id FROM contact_stats WHERE COALESCE(person_id, contact_id) = ? UNION SELECT ?`).pluck().all(id, id) as number[]

const toMsg = (r: { ts: string; dir: string; body: string | null }): Msg => ({
  t: Date.parse(r.ts), you: r.dir === 'out', len: r.body == null ? null : r.body.length,
  q: !!r.body?.includes('?'), laugh: r.body ? LAUGH.test(r.body) : false,
})

/** A conversa privada com a pessoa (sem grupos), em ordem. */
export function privateMessages(db: DB, id: number): Msg[] {
  const rows = db.prepare(`
    SELECT i.timestamp ts, i.direction dir, mt.body FROM interaction i
    JOIN thread th ON th.id = i.thread_id AND th.is_group = 0
    LEFT JOIN message_text mt ON mt.interaction_id = i.id
    WHERE i.contact_id IN (SELECT value FROM json_each(?)) ORDER BY i.timestamp`).all(JSON.stringify(contactIds(db, id))) as { ts: string; dir: string; body: string | null }[]
  return rows.map(toMsg).filter((m) => Number.isFinite(m.t))
}

/** Comparação: as mesmas medidas, na mesma janela de 12 meses, pras outras relações com conversa privada de verdade. */
function baseline(db: DB, exceptId: number, now: number) {
  const rows = db.prepare(`
    SELECT COALESCE(s.person_id, i.contact_id) pid, i.timestamp ts, i.direction dir FROM interaction i
    JOIN thread th ON th.id = i.thread_id AND th.is_group = 0
    JOIN contact_stats s ON s.contact_id = i.contact_id AND s.is_self = 0
    WHERE i.timestamp >= ? ORDER BY pid, i.timestamp`).all(new Date(now - 365 * DAY).toISOString()) as { pid: number; ts: string; dir: string }[]
  const byPerson = new Map<number, Msg[]>()
  for (const r of rows) {
    const list = byPerson.get(r.pid) ?? []
    list.push({ t: Date.parse(r.ts), you: r.dir === 'out', len: null, q: false, laugh: false })
    byPerson.set(r.pid, list)
  }
  const people = [...byPerson.entries()].filter(([pid, xs]) => pid !== exceptId && xs.length >= 60).map(([, xs]) => ({
    vol90: xs.filter((m) => m.t > now - 90 * DAY).length,
    start: initiative(xs).you_start_share,
    rep: replies(xs),
  }))
  return {
    people: people.length,
    volumes90: people.map((p) => p.vol90),
    you_start_share_median: round(median(people.map((p) => p.start).filter((x): x is number => x != null)), 0),
    your_first_reply_median_min: round(median(people.map((p) => p.rep.your_first_reply_median_min).filter((x): x is number => x != null))),
    their_first_reply_median_min: round(median(people.map((p) => p.rep.their_first_reply_median_min).filter((x): x is number => x != null))),
  }
}

export type Dynamics = ReturnType<typeof relationshipDynamics>

/** A dinâmica da relação com uma pessoa (id do registro principal). null quando não há conversa privada. */
export function relationshipDynamics(db: DB, id: number, now = Date.now()) {
  const all = privateMessages(db, id)
  if (!all.length) return null
  const year = all.filter((m) => m.t > now - 365 * DAY)
  const window = year.length >= 30 ? year : all
  const you = all.filter((m) => m.you).length
  const base = baseline(db, id, now)
  const vol90 = all.filter((m) => m.t > now - 90 * DAY).length
  const ini = initiative(window)
  const rep = replies(window)
  return {
    history: { first: new Date(all[0].t).toISOString().slice(0, 10), last: new Date(all[all.length - 1].t).toISOString().slice(0, 10), messages: all.length, you, them: all.length - you, you_share: pct(you, all.length) },
    window: window === year ? 'últimos 12 meses' : 'histórico todo (menos de 30 mensagens no último ano)',
    initiative: ini,
    replies: rep,
    timing: timing(window),
    style: style(window),
    trend: trend(all, now),
    months: months(all, now),
    compared_to_others: base.people ? {
      relationships_compared: base.people,
      volume_last_90d: vol90,
      volume_rank_last_90d: 1 + base.volumes90.filter((v) => v > vol90).length,
      median_volume_last_90d: median(base.volumes90),
      you_start_share_median: base.you_start_share_median,
      your_first_reply_median_min: base.your_first_reply_median_min,
      their_first_reply_median_min: base.their_first_reply_median_min,
    } : null,
  }
}
