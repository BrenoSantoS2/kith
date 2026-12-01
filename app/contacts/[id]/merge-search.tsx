'use client'
import { Merge, Search } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'

type Hit = { id: number; display_name: string | null; source: string; company: string | null; position: string | null; tier: string; phones: string | null; handle: string | null }

/** "unir com…": busca outro contato e grava que é a mesma pessoa (desfaz com "separar"). */
export default function MergeSearch({ id, name }: { id: number; name: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Hit[]>([])
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => { if (open) input.current?.focus() }, [open])
  useEffect(() => {
    const t = q.trim()
    if (t.length < 2) { setHits([]); return }
    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      fetch(`/api/contacts?${new URLSearchParams({ q: t, tier: 'todos', limit: '8' })}`, { signal: ctrl.signal })
        .then((r) => r.json()).then((r: { rows: Hit[] }) => setHits(r.rows.filter((h) => h.id !== id))).catch(() => {})
    }, 150)
    return () => { clearTimeout(timer); ctrl.abort() }
  }, [q, id])

  async function merge(h: Hit) {
    if (!confirm(`Unir “${name}” com “${h.display_name ?? '—'}” (${h.source})? Dá pra desfazer depois com “separar”.`)) return
    setBusy(true)
    try {
      const r = await fetch('/api/matches', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ a: id, b: h.id, decision: 'same' }) })
      if (!r.ok) throw new Error((await r.json()).error)
      setOpen(false); setQ('')
      router.refresh()
    } catch (e) {
      alert(`não deu: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  if (!open) return <button type="button" className="btn gap-1.5 !py-1" onClick={() => setOpen(true)}><Merge size={12} /> unir com…</button>
  return (
    <div className="relative">
      <div className="relative">
        <Search size={13} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-metal-600" />
        <input ref={input} className="field w-72 !py-1 !pl-8 !text-[14px]" placeholder="nome, telefone, @, email…" value={q} disabled={busy}
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setOpen(false); setQ('') } }} onBlur={() => setTimeout(() => { if (!q) setOpen(false) }, 150)} />
      </div>
      {hits.length > 0 && (
        <div className="absolute top-full left-0 z-20 mt-1 w-[26rem] overflow-hidden rounded-md border border-border-strong bg-stone-50 shadow-panel">
          {hits.map((h) => (
            <button key={h.id} type="button" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={() => merge(h)}
              className="flex w-full items-baseline gap-2 px-3 py-2 text-left text-[14px] hover:bg-stone-200">
              <span className="truncate text-ink">{h.display_name ?? '—'}</span>
              <span className="label shrink-0 !text-[11px]">{h.source}</span>
              <span className="label ml-auto truncate !text-[11px]">{[h.position, h.company].filter(Boolean).join(' · ') || h.handle || h.phones?.split(' ')[0] || ''}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
