import { beforeEach, describe, expect, it } from 'vitest'
import { openDb, refreshStats, type DB } from '../../db'
import { loadMessages, toUiTurns } from './agent'
import { CONTEXT_TAG, findMentions, prefetch, quickSystemPrompt } from './quick'

let db: DB
let seq = 0
function li(name: string, company: string, position: string, url?: string) {
  return Number(db.prepare(`INSERT INTO contact(source, source_id, display_name, company, position, connected_on, profile_url) VALUES ('linkedin', ?, ?, ?, ?, '2024-01-01', ?)`).run(`u${++seq}`, name, company, position, url ?? null).lastInsertRowid)
}

beforeEach(() => { db = openDb(':memory:'); seq = 0 })

describe('modo rápido do chat', () => {
  it('acha pessoa pelo nome (sem acento e minúsculo), empresa e link do LinkedIn', () => {
    const carla = li('Carla Souza', 'Acme Pagamentos', 'CEO')
    const fer = li('Fernando Mendes', 'Foo', 'Partner', 'https://www.linkedin.com/in/fermendes')
    li('Duda Reis', 'Vale', 'Analyst')
    refreshStats(db)

    expect(findMentions(db, 'como eu chego na carla souza?').people).toEqual([carla])
    expect(findMentions(db, 'quem eu conheço na acme pagamentos?').companies).toEqual(['Acme Pagamentos'])
    expect(findMentions(db, 'quem é https://linkedin.com/in/fermendes ?').people).toEqual([fer])
    // primeiro nome sozinho não basta (falso positivo demais)
    expect(findMentions(db, 'fala com a carla').people).toEqual([])
  })

  it('empresa de uma palavra só precisa estar com maiúscula e fora do começo da frase', () => {
    li('Duda Reis', 'Vale', 'Analyst')
    refreshStats(db)
    expect(findMentions(db, 'vale a pena falar com ela?').companies).toEqual([])
    expect(findMentions(db, 'isso vale 10.000.000').companies).toEqual([])
    expect(findMentions(db, 'quem eu conheço na Vale?').companies).toEqual(['Vale'])
  })

  it('número solto não vira telefone', () => {
    refreshStats(db)
    expect(findMentions(db, 'custa 10.000.000 em 2025-2026').outside).toEqual([])
  })

  it('monta o contexto e o prompt enxuto, e o contexto não aparece na tela', () => {
    const carla = li('Carla Souza', 'Acme Pagamentos', 'CEO')
    refreshStats(db)
    const ctx = prefetch(db, 'como chego na Carla Souza?')!
    expect(ctx.startsWith(CONTEXT_TAG)).toBe(true)
    expect(ctx).toContain(`Pessoa [${carla}]`)
    expect(prefetch(db, 'quem eu não falo há 6 meses?')).toBeNull()
    expect(quickSystemPrompt(db)).toContain('modo rápido')

    const chat = Number(db.prepare(`INSERT INTO chat(title, created_at, updated_at) VALUES ('t', 'x', 'x')`).run().lastInsertRowid)
    db.prepare(`INSERT INTO chat_message(chat_id, role, content_json, created_at) VALUES (?, 'user', ?, 'x')`)
      .run(chat, JSON.stringify([{ type: 'text', text: 'como chego na Carla Souza?' }, { type: 'text', text: ctx }]))
    expect(toUiTurns(db, loadMessages(db, chat))).toEqual([{ role: 'user', text: 'como chego na Carla Souza?' }])
  })
})
