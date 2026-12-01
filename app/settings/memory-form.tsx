'use client'
import { useMemo, useState } from 'react'
import { MagnifyingGlass, Plus, Trash, User, UserCircle } from '@phosphor-icons/react'
import type { MemoryItem } from '@/lib/chat/memory'
import './memory.css'

type Tab = 'tudo' | 'voce' | 'pessoas'

const day = (iso: string) => {
  const d = new Date(iso + (iso.length === 10 ? 'T12:00:00' : ''))
  return isNaN(+d) ? iso : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '')
}

export default function MemoryForm({ initial }: { initial: MemoryItem[] }) {
  const [items, setItems] = useState(initial)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState<Tab>('tudo')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<number | null>(null)

  async function call(init: RequestInit, query = '') {
    setBusy(true)
    const res = await fetch(`/api/settings/memory${query}`, init)
    const body = (await res.json().catch(() => ({}))) as { items?: MemoryItem[] }
    setBusy(false)
    if (res.ok && body.items) setItems(body.items)
    return res.ok
  }

  const counts = { tudo: items.length, voce: items.filter((m) => !m.person).length, pessoas: items.filter((m) => m.person).length }
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase()
    return items
      .filter((m) => (tab === 'voce' ? !m.person : tab === 'pessoas' ? !!m.person : true))
      .filter((m) => !n || m.text.toLowerCase().includes(n) || m.person?.toLowerCase().includes(n))
      .slice()
      .reverse() // mais novos primeiro
  }, [items, tab, q])

  return (
    <div className="km">
      <form className="km-add" onSubmit={async (e) => { e.preventDefault(); if (text.trim() && await call({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })) setText('') }}>
        <Plus size={16} weight="bold" className="km-add__icon" />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ensinar algo: minha empresa faz… / Ana Souza é minha prima…" />
        <button type="submit" disabled={busy || !text.trim()} className="btn btn-primary !py-1.5 !px-4">Guardar</button>
      </form>

      {items.length > 0 ? (
        <>
          <div className="km-bar">
            <div className="km-tabs" role="tablist">
              {(['tudo', 'voce', 'pessoas'] as Tab[]).map((t) => (
                <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)}>
                  {t === 'tudo' ? 'Tudo' : t === 'voce' ? 'Você' : 'Pessoas'}<span>{counts[t]}</span>
                </button>
              ))}
            </div>
            {items.length > 6 && (
              <label className="km-search">
                <MagnifyingGlass size={14} weight="bold" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="buscar" />
              </label>
            )}
          </div>

          <ul className="km-list">
            {shown.map((m) => (
              <li key={m.id} className="km-item" data-open={open === m.id || undefined}>
                <span className="km-item__icon">{m.person ? <User size={14} weight="fill" /> : <UserCircle size={14} weight="fill" />}</span>
                <button type="button" className="km-item__body" onClick={() => setOpen(open === m.id ? null : m.id)}>
                  {m.person && <a href={`/contacts/${m.person_id}`} onClick={(e) => e.stopPropagation()} className="km-person">{m.person}</a>}
                  <span className="km-text">{m.text}</span>
                </button>
                <span className="km-date">{day(m.at)}</span>
                <button type="button" className="km-del" aria-label="apagar" title="apagar" disabled={busy} onClick={() => call({ method: 'DELETE' }, `?id=${m.id}`)}>
                  <Trash size={14} weight="fill" />
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="km-empty">Nada com “{q}”.</li>}
          </ul>
        </>
      ) : <p className="km-empty">Nada ainda. O chat grava sozinho o que aprende com você; você também pode escrever acima.</p>}
    </div>
  )
}
