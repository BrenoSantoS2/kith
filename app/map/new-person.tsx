'use client'
// Cadastro de pessoa sem sair do mapa. Mesmo formulário de Minha rede; o que estiver
// selecionado no mapa (setor, empresa ou círculo) já vem marcado na ficha nova.
import { X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPerson, messageOf } from '../network/api'
import { emptyDraft, knownTags, type Draft } from '../network/format'
import { PersonForm } from '../network/person-form'
import type { Person } from '../network/types'
import '../network/network.css'

export type NewPersonPrefill = Partial<Pick<Draft, 'company' | 'sectors' | 'circles'>> & { hint?: string }

export default function NewPersonDialog({ people, tags, prefill, onClose, onCreated }: {
  people: Person[]
  /** grupos e setores criados no mapa, mesmo vazios */
  tags?: { circles: readonly string[]; sectors: readonly string[] }
  prefill: NewPersonPrefill | null
  onClose: () => void
  onCreated: (person: Person) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const known = useMemo(() => knownTags(people, tags), [people, tags])
  const initial = useMemo<Draft>(() => {
    const draft = emptyDraft()
    if (prefill?.company) draft.company = prefill.company
    if (prefill?.sectors) draft.sectors = prefill.sectors
    if (prefill?.circles) draft.circles = prefill.circles
    return draft
  }, [prefill])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  async function save(input: Parameters<typeof createPerson>[0]) {
    setBusy(true)
    setError(null)
    try {
      onCreated(await createPerson(input))
    } catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <div className="map-dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="map-dialog" role="dialog" aria-modal="true" aria-labelledby="map-new-person">
        <button type="button" className="map-inspector-close" onClick={onClose} disabled={busy} aria-label="Fechar"><X size={15} /></button>
        <div className="space-y-1 pr-10">
          <h2 id="map-new-person" className="text-lead">Nova pessoa</h2>
          <p className="label !text-[12px]">{prefill?.hint ?? 'Só o nome é obrigatório. Ela aparece no mapa assim que você salvar.'}</p>
        </div>
        <PersonForm initial={initial} submitLabel="Cadastrar" busy={busy} error={error} onSave={save} onCancel={onClose} known={known} />
      </div>
    </div>
  )
}
