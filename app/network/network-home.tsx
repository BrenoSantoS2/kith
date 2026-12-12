'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { createPerson, listPeople, listTags, messageOf, type Tags } from './api'
import { emptyDraft, fmtDay, isDue, knownTags, matchesQuery, peopleLabel, sortPeople } from './format'
import { PersonForm } from './person-form'
import type { Person } from './types'

export default function NetworkHome() {
  const router = useRouter()
  const [people, setPeople] = useState<Person[]>([])
  const [tags, setTags] = useState<Tags>({ circles: [], sectors: [] })
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    // grupos criados no mapa só entram como sugestão: se falhar, a lista de pessoas segue
    listTags().then((t) => { if (live) setTags(t) }).catch(() => {})
    listPeople()
      .then((rows) => {
        if (!live) return
        setPeople(rows)
        setStatus('ready')
        setLoadError(null)
      })
      .catch((err: unknown) => {
        if (!live) return
        setStatus('error')
        setLoadError(messageOf(err))
      })
    return () => { live = false }
  }, [tick])

  const known = useMemo(() => knownTags(people, tags), [people, tags])
  const shown = useMemo(() => sortPeople(people).filter((person) => matchesQuery(person, query)), [people, query])

  async function save(input: Parameters<typeof createPerson>[0]) {
    setSaving(true)
    setSaveError(null)
    try {
      const person = await createPerson(input)
      router.push(`/network/${person.id}`)
    } catch (err) {
      setSaveError(messageOf(err))
      setSaving(false)
    }
  }

  return (
    <div className="net">
      <header className="net-head">
        <div>
          <h1 className="text-title">Minha rede</h1>
          <p className="net-lead">Você cadastra cada pessoa na mão. Só o nome é obrigatório. O LinkedIn entra só como link: nada é buscado nem atualizado por lá.</p>
        </div>
        <Link href="/map" className="btn">Ver mapa</Link>
      </header>

      <section className="net-card" aria-labelledby="net-new">
        <h2 id="net-new">Nova pessoa</h2>
        <p className="net-note">Nada é importado. O cadastro existe quando você salva.</p>
        <PersonForm initial={emptyDraft()} submitLabel="Cadastrar" busy={saving} error={saveError} onSave={save} known={known} />
      </section>

      <section className="panel net-list" aria-busy={status === 'loading'} aria-labelledby="net-people">
        <div className="panel-head flex items-center justify-between gap-3">
          <span id="net-people">Pessoas</span>
          {status === 'ready' && <span>{query.trim() ? `${shown.length} de ${people.length}` : peopleLabel(people.length)}</span>}
        </div>

        {status === 'loading' && <p className="net-empty" role="status">Carregando sua rede…</p>}

        {status === 'error' && (
          <div className="net-empty">
            <p className="net-error" role="alert">{loadError ?? 'Não deu pra carregar a rede.'}</p>
            <button type="button" className="btn mt-3" onClick={() => { setStatus('loading'); setTick((value) => value + 1) }}>Tentar de novo</button>
          </div>
        )}

        {status === 'ready' && people.length === 0 && (
          <p className="net-empty" role="status">Nenhuma pessoa cadastrada. O nome já basta pra começar.</p>
        )}

        {status === 'ready' && people.length > 0 && (
          <>
            <div className="net-search">
              <label>
                <span className="label">Buscar</span>
                <input className="field" value={query} placeholder="Nome, empresa, grupo" onChange={(event) => setQuery(event.target.value)} />
              </label>
            </div>
            {shown.length === 0 ? (
              <div className="net-empty">
                <p>Nenhuma pessoa com essa busca.</p>
                <button type="button" className="btn mt-3" onClick={() => setQuery('')}>Limpar busca</button>
              </div>
            ) : shown.map((person) => {
              const meta = [person.role, person.company].filter(Boolean).join(' · ')
              const due = isDue(person.nextContactAt)
              return (
                <Link key={person.id} href={`/network/${person.id}`} className="net-row">
                  <span className="min-w-0">
                    <span className="net-row__name">{person.name}</span>
                    {meta && <span className="net-row__meta">{meta}</span>}
                  </span>
                  <span className="net-tags">
                    {person.closeness && <span className="chip">{person.closeness}</span>}
                    {person.sectors.slice(0, 2).map((sector) => <span key={sector} className="chip">{sector}</span>)}
                    {person.circles.slice(0, 1).map((circle) => <span key={circle} className="chip">{circle}</span>)}
                  </span>
                  <span className="net-row__when">
                    {person.nextContactAt && <span data-due={due || undefined}>{due ? 'Retomar' : 'Próximo'} {fmtDay(person.nextContactAt)}</span>}
                    {person.lastContactAt && <span>último {fmtDay(person.lastContactAt)}</span>}
                  </span>
                </Link>
              )
            })}
          </>
        )}
      </section>
    </div>
  )
}
