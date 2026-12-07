import { describe, expect, it } from 'vitest'
import {
  calendarDay,
  draftToInput,
  emptyDraft,
  fmtDay,
  interactionInput,
  isDue,
  matchesQuery,
  parseId,
  peopleLabel,
  safeHttpUrl,
  sortInteractions,
  todayISO,
} from './format'
import type { Person } from './types'

const person = (partial: Partial<Person> & Pick<Person, 'id' | 'name'>): Person => ({
  linkedinUrl: null, company: null, role: null, experience: null, networkSize: null, capitalAccess: null, closeness: null,
  sectors: [], circles: [], relationshipTypes: [], notes: null, nextContactAt: null, lastContactAt: null,
  ...partial,
})

describe('cadastro manual', () => {
  it('exige nome e zera o resto', () => {
    const blank = draftToInput(emptyDraft())
    expect(blank.ok).toBe(false)
    const named = draftToInput({ ...emptyDraft(), name: '  Ana  ' })
    expect(named).toEqual({
      ok: true,
      input: {
        name: 'Ana', linkedinUrl: null, company: null, role: null, experience: null, networkSize: null, capitalAccess: null, closeness: null,
        sectors: [], circles: [], relationshipTypes: [], notes: null, nextContactAt: null,
      },
    })
    if (named.ok) expect(named.input).not.toHaveProperty('score')
  })

  it('aceita LinkedIn só como link http(s)', () => {
    const ok = draftToInput({ ...emptyDraft(), name: 'Ana', linkedinUrl: 'https://www.linkedin.com/in/ana' })
    expect(ok.ok && ok.input.linkedinUrl).toBe('https://www.linkedin.com/in/ana')
    expect(draftToInput({ ...emptyDraft(), name: 'Ana', linkedinUrl: 'javascript:alert(1)' }).ok).toBe(false)
    expect(safeHttpUrl('data:text/html,hi')).toBeNull()
    expect(safeHttpUrl('//evil.test')).toBeNull()
  })

  it('não transforma a data de calendário pelo fuso', () => {
    expect(fmtDay('2026-12-07')).toBe('07/12/2026')
    expect(fmtDay('2026-12-07T00:00:00.000Z')).toBe('07/12/2026')
    expect(calendarDay('2026-02-31')).toBeNull()
    expect(isDue('2026-12-07', '2026-12-07')).toBe(true)
    expect(isDue('2026-12-08', '2026-12-07')).toBe(false)
    expect(todayISO(new Date(2026, 11, 7, 23, 30))).toBe('2026-12-07')
  })

  it('deduplica grupos e acha a pessoa sem acento', () => {
    const saved = draftToInput({ ...emptyDraft(), name: 'João', circles: ['Amigos', 'amigos', ' Família '] })
    expect(saved.ok && saved.input.circles).toEqual(['Amigos', 'Família'])
    expect(matchesQuery(person({ id: 1, name: 'João', company: 'Nubank' }), 'joao')).toBe(true)
    expect(matchesQuery(person({ id: 1, name: 'João' }), 'banco')).toBe(false)
    expect(peopleLabel(1)).toBe('1 pessoa')
    expect(parseId('map')).toBeNull()
    expect(parseId('15')).toBe(15)
  })

  it('valida a anotação sem inventar campo extra', () => {
    expect(interactionInput('2026-12-07', '  café ').ok && interactionInput('2026-12-07', '  café ')).toEqual({ ok: true, body: { date: '2026-12-07', note: 'café' } })
    expect(interactionInput('2026-02-31', 'café').ok).toBe(false)
    expect(sortInteractions([{ id: 1, date: '2026-12-01', note: 'a' }, { id: 2, date: '2026-12-07', note: 'b' }]).map((item) => item.id)).toEqual([2, 1])
  })
})
