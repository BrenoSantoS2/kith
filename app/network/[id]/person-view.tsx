'use client'
import Link from 'next/link'
import { useEffect, useId, useState, type FormEvent } from 'react'
import { addInteraction, listInteractions, listPeople, listTags, messageOf, updatePerson } from '../api'
import { ExternalLink } from '../fields'
import { calendarDay, fmtDay, interactionInput, isDue, knownTags, parseId, personToDraft, sortInteractions, todayISO } from '../format'
import { PersonForm } from '../person-form'
import type { Interaction, Person, PersonInput } from '../types'

type Phase =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'missing' }
  | { kind: 'ready'; person: Person; interactions: Interaction[]; logError: string | null; logLoading: boolean }

export default function PersonView({ id }: { id: string }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  const [tick, setTick] = useState(0)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [known, setKnown] = useState<ReturnType<typeof knownTags>>()

  useEffect(() => {
    const numericId = parseId(id)
    if (numericId == null) {
      setPhase({ kind: 'missing' })
      return
    }
    let live = true
    setPhase({ kind: 'loading' })
    setEditing(false)
    ;(async () => {
      try {
        const people = await listPeople()
        if (!live) return
        const tags = await listTags().catch(() => undefined)
        if (!live) return
        setKnown(knownTags(people, tags))
        const person = people.find((item) => item.id === numericId)
        if (!person) {
          setPhase({ kind: 'missing' })
          return
        }
        setPhase({ kind: 'ready', person, interactions: [], logError: null, logLoading: true })
        try {
          const interactions = sortInteractions(await listInteractions(numericId))
          if (!live) return
          setPhase({ kind: 'ready', person, interactions, logError: null, logLoading: false })
        } catch (err) {
          if (!live) return
          setPhase({ kind: 'ready', person, interactions: [], logError: messageOf(err), logLoading: false })
        }
      } catch (err) {
        if (!live) return
        setPhase({ kind: 'error', message: messageOf(err) })
      }
    })()
    return () => { live = false }
  }, [id, tick])

  async function save(input: PersonInput) {
    if (phase.kind !== 'ready') return
    const personId = phase.person.id
    setSaving(true)
    setSaveError(null)
    try {
      const person = await updatePerson(personId, input)
      setPhase((current) => current.kind === 'ready' ? { ...current, person } : current)
      setEditing(false)
    } catch (err) {
      setSaveError(messageOf(err))
    } finally {
      setSaving(false)
    }
  }

  async function retryLog() {
    if (phase.kind !== 'ready') return
    const personId = phase.person.id
    setPhase((current) => current.kind === 'ready' ? { ...current, logLoading: true, logError: null } : current)
    try {
      const interactions = sortInteractions(await listInteractions(personId))
      setPhase((current) => current.kind === 'ready' ? { ...current, interactions, logLoading: false, logError: null } : current)
    } catch (err) {
      setPhase((current) => current.kind === 'ready' ? { ...current, logLoading: false, logError: messageOf(err) } : current)
    }
  }

  if (phase.kind === 'loading') {
    return <div className="net"><p className="net-empty" role="status">Carregando a ficha…</p></div>
  }
  if (phase.kind === 'error') {
    return (
      <div className="net">
        <p className="net-error" role="alert">{phase.message}</p>
        <button type="button" className="btn mt-3" onClick={() => setTick((value) => value + 1)}>Tentar de novo</button>
      </div>
    )
  }
  if (phase.kind === 'missing') {
    return (
      <div className="net">
        <h1 className="text-title">Pessoa não encontrada</h1>
        <p className="net-lead">Esse cadastro não está na lista.</p>
        <Link href="/network" className="btn mt-6">Voltar pra lista</Link>
      </div>
    )
  }

  const { person, interactions, logError, logLoading } = phase
  const due = isDue(person.nextContactAt)
  const mapHref = `/map?focus=person:${person.id}`

  return (
    <div className="net">
      <div className="label mb-2">
        <Link href="/network" className="hover:text-ink">Minha rede</Link>
        <span className="mx-2 text-border-strong">/</span>
        {person.name}
      </div>

      <div className="net-title-row">
        <h1 className="text-title">{person.name}</h1>
        {!editing && <button type="button" className="btn" onClick={() => { setSaveError(null); setEditing(true) }}>Editar</button>}
      </div>
      {!editing && (person.role || person.company) && <p className="net-sub">{[person.role, person.company].filter(Boolean).join(' · ')}</p>}

      <div className="net-meta">
        {person.nextContactAt && (
          <span className="chip" data-due={due || undefined}>{due ? 'Retomar' : 'Próximo contato'} {fmtDay(person.nextContactAt)}</span>
        )}
        {person.lastContactAt && <span className="label">Último contato {fmtDay(person.lastContactAt)}</span>}
        {mapHref && <Link href={mapHref} className="net-ext">Ver no mapa</Link>}
      </div>

      {editing ? (
        <div className="net-card">
          <PersonForm
            key={`${person.id}-${person.name}`}
            initial={personToDraft(person)}
            submitLabel="Salvar"
            busy={saving}
            error={saveError}
            onSave={save}
            known={known}
            onCancel={() => { setSaveError(null); setEditing(false) }}
          />
        </div>
      ) : (
        <Ficha person={person} />
      )}

      <section className="net-card" aria-labelledby="net-log">
        <h2 id="net-log">Histórico</h2>
        <p className="net-note">Anote uma conversa. Nada é importado de outro lugar.</p>
        <InteractionForm personId={person.id} onCreated={(interaction) => {
          setPhase((current) => current.kind === 'ready'
            ? { ...current, interactions: sortInteractions([interaction, ...current.interactions.filter((item) => item.id !== interaction.id)]) }
            : current)
          listPeople()
            .then((people) => {
              const fresh = people.find((item) => item.id === person.id)
              if (!fresh) return
              setPhase((current) => current.kind === 'ready' ? { ...current, person: { ...current.person, lastContactAt: fresh.lastContactAt } } : current)
            })
            .catch(() => { /* a nota já entrou; o último contato atualiza ao reabrir a ficha */ })
        }} />
        {logLoading && <p className="net-empty" role="status">Carregando o histórico…</p>}
        {logError && (
          <div className="net-empty">
            <p className="net-error" role="alert">{logError}</p>
            <button type="button" className="btn mt-3" onClick={() => void retryLog()}>Tentar de novo</button>
          </div>
        )}
        {!logLoading && !logError && interactions.length === 0 && <p className="net-empty" role="status">Nenhuma conversa anotada.</p>}
        {interactions.length > 0 && (
          <ol className="net-log">
            {interactions.map((item) => (
              <li key={item.id}>
                <time dateTime={calendarDay(item.date) ?? undefined}>{fmtDay(item.date)}</time>
                <p>{item.note}</p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}

function Ficha({ person }: { person: Person }) {
  const hasBody = Boolean(
    person.linkedinUrl || person.experience || person.networkSize || person.capitalAccess || person.closeness || person.notes
    || person.circles.length || person.relationshipTypes.length || person.sectors.length,
  )
  if (!hasBody) return <div className="net-card"><p className="net-note">O restante da ficha está em branco.</p></div>
  return (
    <div className="net-card">
      <dl className="net-dl">
        {person.linkedinUrl && <Row label="LinkedIn"><ExternalLink href={person.linkedinUrl} /></Row>}
        {person.experience && <Row label="Experiência">{person.experience}</Row>}
        {person.networkSize && <Row label="Tamanho da rede">{person.networkSize}</Row>}
        {person.capitalAccess && <Row label="Acesso a capital">{person.capitalAccess}</Row>}
        {person.closeness && <Row label="Proximidade">{person.closeness}</Row>}
        {person.circles.length > 0 && <Row label="Grupos"><Tags values={person.circles} /></Row>}
        {person.relationshipTypes.length > 0 && <Row label="Relacionamento"><Tags values={person.relationshipTypes} /></Row>}
        {person.sectors.length > 0 && <Row label="Setores"><Tags values={person.sectors} /></Row>}
        {person.notes && <Row label="Notas"><span className="whitespace-pre-wrap">{person.notes}</span></Row>}
      </dl>
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  )
}

function Tags({ values }: { values: string[] }) {
  return <span className="net-tags">{values.map((value) => <span key={value} className="chip">{value}</span>)}</span>
}

function InteractionForm({ personId, onCreated }: { personId: number; onCreated: (interaction: Interaction) => void }) {
  const [date, setDate] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const errorId = useId()

  useEffect(() => { setDate((current) => current || todayISO()) }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const result = interactionInput(date, note)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const interaction = await addInteraction(personId, result.body)
      setNote('')
      onCreated(interaction)
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="net-log-form" onSubmit={submit} aria-describedby={error ? errorId : undefined}>
      <label className="net-field">
        <span className="net-label">Data</span>
        <input className="field net-input" type="date" required value={date} onChange={(event) => setDate(event.target.value)} />
      </label>
      <label className="net-field">
        <span className="net-label">O que aconteceu</span>
        <textarea className="net-area" rows={2} required value={note} onChange={(event) => setNote(event.target.value)} />
      </label>
      <button className="btn btn-primary" type="submit" disabled={busy || !note.trim() || !date}>{busy ? 'Anotando…' : 'Anotar'}</button>
      {error && <p id={errorId} className="net-error net-log-error" role="alert">{error}</p>}
    </form>
  )
}
