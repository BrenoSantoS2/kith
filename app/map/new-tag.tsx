'use client'
// Cria um grupo (mapa Social) ou um setor (mapa Profissional) direto no mapa, mesmo sem ninguém dentro.
// Depois é só usar "Nova pessoa" com ele selecionado: o grupo ou setor já vem marcado na ficha.
import { X } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { createTag, messageOf, type TagKind } from '../network/api'
import '../network/network.css'

const COPY: Record<TagKind, { title: string; label: string; placeholder: string; hint: string }> = {
  circle: { title: 'Novo grupo', label: 'Nome do grupo', placeholder: 'Ex.: Corrida de domingo', hint: 'Aparece no mapa Social, mesmo vazio.' },
  sector: { title: 'Novo setor', label: 'Nome do setor', placeholder: 'Ex.: Agronegócio', hint: 'Aparece no mapa Profissional, mesmo vazio.' },
}

export default function NewTagDialog({ initialKind, onClose, onCreated }: {
  initialKind: TagKind
  onClose: () => void
  onCreated: (kind: TagKind, name: string) => void
}) {
  const [kind, setKind] = useState<TagKind>(initialKind)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) { setError('Dê um nome.'); return }
    setBusy(true)
    setError(null)
    try {
      const tag = await createTag(kind, name)
      onCreated(kind, tag.name)
    } catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }

  const copy = COPY[kind]
  return (
    <div className="map-dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="map-dialog" role="dialog" aria-modal="true" aria-labelledby="map-new-tag">
        <button type="button" className="map-inspector-close" onClick={onClose} disabled={busy} aria-label="Fechar"><X size={15} /></button>
        <div className="space-y-1 pr-10">
          <h2 id="map-new-tag" className="text-lead">{copy.title}</h2>
          <p className="label !text-[12px]">{copy.hint}</p>
        </div>
        <form className="net-form" onSubmit={submit}>
          <div className="net-field" role="group" aria-label="Tipo">
            <span className="net-label">O que criar</span>
            <div className="net-chips">
              <button type="button" className="net-chip" aria-pressed={kind === 'circle'} onClick={() => setKind('circle')} disabled={busy}>Grupo</button>
              <button type="button" className="net-chip" aria-pressed={kind === 'sector'} onClick={() => setKind('sector')} disabled={busy}>Setor</button>
            </div>
          </div>
          <label className="net-field">
            <span className="net-label">{copy.label} <span className="net-opt">obrigatório</span></span>
            <input className="field net-input" autoFocus autoComplete="off" value={name} placeholder={copy.placeholder} onChange={(e) => setName(e.target.value)} />
          </label>
          {error && <p className="net-error" role="alert">{error}</p>}
          <div className="net-actions">
            <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Criando…' : 'Criar'}</button>
            <button className="btn" type="button" onClick={onClose} disabled={busy}>Cancelar</button>
          </div>
        </form>
      </div>
    </div>
  )
}
