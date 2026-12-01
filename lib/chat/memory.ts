import type { DB } from '../../db'
import { getSetting, setSetting } from '../settings'

// Memória do chat: fatos curtos sobre o usuário (quem é, o que a empresa dele faz, parentescos, objetivos).
// O modelo grava com a ferramenta remember; o usuário vê e apaga em Configurações. Vai inteira no system prompt.

export type MemoryItem = { id: number; text: string; at: string; person_id?: number; person?: string }

const KEY = 'chat_memory'
const MAX_ITEMS = 80
const MAX_LEN = 400

export function listMemory(db: DB): MemoryItem[] {
  try { return JSON.parse(getSetting(db, KEY) ?? '[]') as MemoryItem[] } catch { return [] }
}

export function addMemory(db: DB, text: string, personId?: number): MemoryItem {
  const t = text.replace(/\s+/g, ' ').trim().slice(0, MAX_LEN)
  if (!t) throw new Error('fato vazio')
  const items = listMemory(db)
  const dup = items.find((m) => m.text.toLowerCase() === t.toLowerCase())
  if (dup) return dup
  const item: MemoryItem = { id: Math.max(0, ...items.map((m) => m.id)) + 1, text: t, at: new Date().toISOString().slice(0, 10) }
  if (personId != null) {
    const pid = (db.prepare(`SELECT COALESCE(person_id, contact_id) FROM contact_stats WHERE contact_id = ?`).pluck().get(personId) as number | undefined) ?? personId
    const name = db.prepare(`SELECT display_name FROM contact WHERE id = ?`).pluck().get(pid) as string | undefined
    if (!name) throw new Error(`pessoa ${personId} não existe`)
    item.person_id = pid; item.person = name
  }
  setSetting(db, KEY, JSON.stringify([...items, item].slice(-MAX_ITEMS)))
  return item
}

export function removeMemory(db: DB, id: number): boolean {
  const items = listMemory(db)
  const next = items.filter((m) => m.id !== id)
  setSetting(db, KEY, next.length ? JSON.stringify(next) : null)
  return next.length !== items.length
}

/** Notas da memória sobre cada pessoa (pela pessoa unificada). */
export function notesByPerson(db: DB): Map<number, string[]> {
  const m = new Map<number, string[]>()
  for (const it of listMemory(db)) if (it.person_id != null) m.set(it.person_id, [...(m.get(it.person_id) ?? []), it.text])
  return m
}
