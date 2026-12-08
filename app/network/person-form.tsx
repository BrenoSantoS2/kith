'use client'
import { useId, useMemo, useState, type FormEvent } from 'react'
import { DimensionField, MultiField } from './fields'
import { draftToInput, sameText, type Draft } from './format'
import { CAPITAL_ACCESS, CIRCLES, CLOSENESS, EXPERIENCE, NETWORK_SIZE, RELATIONSHIPS, SECTORS } from './suggestions'
import type { PersonInput } from './types'

/** Sugestões fixas mais o que você já escreveu em outras fichas (setores e grupos novos voltam como atalho). */
function withKnown(base: readonly string[], known: readonly string[] | undefined): string[] {
  const out = [...base]
  for (const value of known ?? []) if (value.trim() && !out.some((item) => sameText(item, value))) out.push(value.trim())
  return out
}

export function PersonForm({ initial, submitLabel, busy, error, onSave, onCancel, known }: {
  initial: Draft
  /** valores já usados nas fichas, para sugerir junto com os fixos */
  known?: { sectors?: readonly string[]; circles?: readonly string[] }
  submitLabel: string
  busy: boolean
  error: string | null
  onSave: (input: PersonInput) => void
  onCancel?: () => void
}) {
  const [draft, setDraft] = useState(initial)
  const [localError, setLocalError] = useState<string | null>(null)
  const errorId = useId()
  const shown = localError ?? error
  const sectorSuggestions = useMemo(() => withKnown(SECTORS, known?.sectors), [known?.sectors])
  const circleSuggestions = useMemo(() => withKnown(CIRCLES, known?.circles), [known?.circles])

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const result = draftToInput(draft)
    if (!result.ok) {
      setLocalError(result.error)
      return
    }
    setLocalError(null)
    onSave(result.input)
  }

  return (
    <form className="net-form" onSubmit={submit} aria-describedby={shown ? errorId : undefined}>
      <label className="net-field">
        <span className="net-label">Nome <span className="net-opt">obrigatório</span></span>
        <input className="field net-input" name="name" required autoComplete="name" value={draft.name} onChange={(event) => set('name', event.target.value)} />
      </label>

      <label className="net-field">
        <span className="net-label">LinkedIn <span className="net-opt">opcional</span></span>
        <span className="net-hint">Só o link do perfil. Nada é buscado nem atualizado no LinkedIn.</span>
        <input
          className="field net-input"
          name="linkedin"
          type="url"
          inputMode="url"
          autoComplete="url"
          spellCheck={false}
          placeholder="https://www.linkedin.com/in/…"
          value={draft.linkedinUrl}
          onChange={(event) => set('linkedinUrl', event.target.value)}
        />
      </label>

      <div className="net-split">
        <label className="net-field">
          <span className="net-label">Empresa <span className="net-opt">opcional</span></span>
          <input className="field net-input" name="organization" autoComplete="organization" value={draft.company} onChange={(event) => set('company', event.target.value)} />
        </label>
        <label className="net-field">
          <span className="net-label">Cargo <span className="net-opt">opcional</span></span>
          <input className="field net-input" name="organization-title" autoComplete="organization-title" value={draft.role} onChange={(event) => set('role', event.target.value)} />
        </label>
      </div>

      <div className="net-block">
        <h3>Grupos e setores</h3>
        <p>Pode marcar vários. Sugestão não cria grupo, relação nem setor sozinho.</p>
        <MultiField label="Grupos" suggestions={circleSuggestions} values={draft.circles} onChange={(circles) => set('circles', circles)} />
        <MultiField label="Relacionamento" suggestions={RELATIONSHIPS} values={draft.relationshipTypes} onChange={(relationshipTypes) => set('relationshipTypes', relationshipTypes)} />
        <MultiField label="Setores" suggestions={sectorSuggestions} values={draft.sectors} onChange={(sectors) => set('sectors', sectors)} />
      </div>

      <div className="net-block">
        <h3>Dimensões</h3>
        <p>Opcionais. Um rótulo por campo, sem nota e sem ranking.</p>
        <div className="net-split">
          <DimensionField label="Experiência" suggestions={EXPERIENCE} value={draft.experience} onChange={(experience) => set('experience', experience)} />
          <DimensionField label="Tamanho da rede" suggestions={NETWORK_SIZE} value={draft.networkSize} onChange={(networkSize) => set('networkSize', networkSize)} />
          <DimensionField label="Acesso a capital" suggestions={CAPITAL_ACCESS} value={draft.capitalAccess} onChange={(capitalAccess) => set('capitalAccess', capitalAccess)} />
          <DimensionField label="Proximidade" suggestions={CLOSENESS} value={draft.closeness} onChange={(closeness) => set('closeness', closeness)} />
        </div>
      </div>

      <label className="net-field">
        <span className="net-label">Notas <span className="net-opt">opcional</span></span>
        <textarea className="net-area" rows={4} value={draft.notes} onChange={(event) => set('notes', event.target.value)} />
      </label>

      <label className="net-field">
        <span className="net-label">Próximo contato <span className="net-opt">opcional</span></span>
        <input className="field net-input net-date" type="date" value={draft.nextContactAt} onChange={(event) => set('nextContactAt', event.target.value)} />
      </label>

      {shown && <p id={errorId} className="net-error" role="alert">{shown}</p>}

      <div className="net-actions">
        <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Salvando…' : submitLabel}</button>
        {onCancel && <button className="btn" type="button" onClick={onCancel} disabled={busy}>Cancelar</button>}
      </div>
    </form>
  )
}
