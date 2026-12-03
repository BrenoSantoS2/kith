import { beforeEach, describe, expect, it } from 'vitest'
import { openDb, refreshStats, type DB } from '../../db'
import { initiative, months, relationshipDynamics, replies, style, trend, type Msg } from './dynamics'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const NOW = Date.parse('2026-12-03T12:00:00Z')
const m = (t: number, you: boolean, body: string | null = null): Msg => ({ t, you, len: body?.length ?? null, q: !!body?.includes('?'), laugh: !!body && /kkk|haha/.test(body) })

describe('dinâmica: funções', () => {
  it('quem puxa assunto: conversa nova depois de 6 h de silêncio', () => {
    const t0 = NOW - 10 * DAY
    const xs = [m(t0, true), m(t0 + MIN, false), m(t0 + 7 * HOUR, false), m(t0 + 7 * HOUR + MIN, true), m(t0 + 20 * HOUR, false)]
    expect(initiative(xs)).toEqual({ conversations: 3, you_started: 1, they_started: 2, you_start_share: 33 })
  })

  it('primeira resposta de cada conversa, de cada lado (o meio da conversa não conta)', () => {
    const t0 = NOW - 10 * DAY
    const xs = [
      m(t0, true), m(t0 + 10 * MIN, false), m(t0 + 11 * MIN, true), // você puxa, ela responde em 10 min
      m(t0 + 8 * HOUR, false), m(t0 + 8 * HOUR + 2 * HOUR, true), // ela puxa, você responde em 2 h
      m(t0 + 30 * HOUR, true), // você puxa e ninguém responde em 12 h
    ]
    const r = replies(xs)
    expect(r.their_first_reply_median_min).toBe(10)
    expect(r.your_first_reply_median_min).toBe(120)
    expect(r.they_answer_within_1h).toBe(100)
    expect(r.you_answer_within_1h).toBe(0)
    expect(r.samples).toEqual({ yours: 1, theirs: 1 })
  })

  it('estilo só com texto suficiente', () => {
    // 40 suas (metade com pergunta) e 20 dela: o lado dela tem texto de menos pra medir
    const xs = [
      ...Array.from({ length: 40 }, (_, i) => m(NOW - i * HOUR, true, i % 2 === 0 ? 'tudo bem? kkk' : 'ok')),
      ...Array.from({ length: 20 }, (_, i) => m(NOW - i * HOUR - MIN, false, 'ok')),
    ]
    const s = style(xs)
    expect(s.you?.question_rate).toBe(50)
    expect(s.you?.laugh_rate).toBe(50)
    expect(s.them).toBeNull()
  })

  it('tendência e maior silêncio', () => {
    const xs = [
      ...Array.from({ length: 90 }, (_, i) => m(NOW - 120 * DAY + i * DAY, i % 2 === 0)), // 1 por dia, de 120 a 31 dias atrás
      ...Array.from({ length: 6 }, (_, i) => m(NOW - 29 * DAY + i * 5 * DAY, true)), // 6 nos últimos 30 dias
    ]
    const t = trend(xs, NOW)
    expect(t.per_day_prev_90).toBe(1)
    expect(t.per_day_last_30).toBe(0.2)
    expect(t.change_vs_prev_pct).toBe(-80)
    expect(t.days_since_last).toBe(4)
  })

  it('mês a mês com a maior subida', () => {
    const jan = Date.parse('2026-07-10T12:00:00Z'), fev = Date.parse('2026-08-10T12:00:00Z')
    const xs = [...Array.from({ length: 25 }, (_, i) => m(jan + i * MIN, true)), ...Array.from({ length: 100 }, (_, i) => m(fev + i * MIN, i % 2 === 0))]
    const r = months(xs, NOW)
    expect(r.by_month).toHaveLength(18)
    expect(r.by_month.find((x) => x.m === '2026-08')).toEqual({ m: '2026-08', you: 50, them: 50 })
    expect(r.biggest_rise).toEqual({ from: '2026-07', to: '2026-08', x: 4 })
    expect(r.busiest_month).toEqual({ m: '2026-08', n: 100 })
  })
})

describe('dinâmica: banco', () => {
  let db: DB
  let seq = 0
  beforeEach(() => { db = openDb(':memory:'); seq = 0 })

  /** Uma pessoa com conversa privada: n mensagens, alternando lados a cada `every` minutos a partir de `start`. */
  function person(name: string, n: number, start: number, opts: { youFirst?: boolean; every?: number; group?: boolean } = {}) {
    const cid = Number(db.prepare(`INSERT INTO contact(source, source_id, display_name) VALUES ('whatsapp', ?, ?)`).run(`c${++seq}`, name).lastInsertRowid)
    const tid = Number(db.prepare(`INSERT INTO thread(source, source_thread_id, title, is_group) VALUES ('whatsapp', ?, ?, ?)`).run(`t${seq}`, name, opts.group ? 1 : 0).lastInsertRowid)
    const ins = db.prepare(`INSERT INTO interaction(contact_id, thread_id, source, ext_id, timestamp, direction) VALUES (?, ?, 'whatsapp', ?, ?, ?)`)
    const txt = db.prepare(`INSERT INTO message_text(interaction_id, body) VALUES (?, ?)`)
    for (let i = 0; i < n; i++) {
      const you = (i % 2 === 0) === (opts.youFirst ?? true)
      const iid = Number(ins.run(cid, tid, `${seq}-${i}`, new Date(start + i * (opts.every ?? 30) * MIN).toISOString(), you ? 'out' : 'in').lastInsertRowid)
      txt.run(iid, you ? 'e aí, tudo certo?' : 'tudo kkk')
    }
    return cid
  }

  it('calcula a relação e compara com as outras', () => {
    const manu = person('Manu Teste', 400, NOW - 60 * DAY, { every: 60 })
    person('Amigo Um', 120, NOW - 80 * DAY, { every: 300 })
    person('Amigo Dois', 80, NOW - 200 * DAY, { every: 600, youFirst: false })
    person('Grupo Família', 500, NOW - 30 * DAY, { group: true }) // grupo não entra
    refreshStats(db)
    const d = relationshipDynamics(db, manu, NOW)!
    expect(d.history.messages).toBe(400)
    expect(d.history.you_share).toBe(50)
    expect(d.window).toBe('últimos 12 meses')
    expect(d.replies.their_first_reply_median_min).toBe(60) // uma conversa só (sem 6 h de pausa), puxada por você
    expect(d.style.you?.question_rate).toBe(100)
    expect(d.style.them?.laugh_rate).toBe(100)
    expect(d.compared_to_others?.relationships_compared).toBe(2)
    expect(d.compared_to_others?.volume_rank_last_90d).toBe(1)
  })

  it('sem conversa privada: null', () => {
    const g = person('Só Grupo', 50, NOW - 10 * DAY, { group: true })
    refreshStats(db)
    expect(relationshipDynamics(db, g, NOW)).toBeNull()
  })
})
