'use client'
import { Check, Eye, EyeOff, Pencil, RotateCcw } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

export default function CircleActions({ circleKey, name, autoName, hidden }: { circleKey: string; name: string; autoName: string; hidden: boolean }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(name)
  const [busy, setBusy] = useState(false)
  async function save(body: { name?: string | null; hidden?: boolean }) {
    setBusy(true)
    try {
      const r = await fetch(`/api/circles/${encodeURIComponent(circleKey)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      if (!r.ok) throw new Error(await r.text())
      setEditing(false)
      router.refresh()
    } catch (e) {
      alert(`não deu pra salvar: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-2">
      {editing ? (
        <form className="flex max-w-xl gap-2" onSubmit={(e) => { e.preventDefault(); save({ name: value }) }}>
          <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} maxLength={120} className="field min-w-0 flex-1 !text-[20px]" />
          <button type="submit" disabled={busy} className="btn btn-primary gap-2"><Check size={14} /> salvar</button>
          <button type="button" onClick={() => { setEditing(false); setValue(name) }} className="btn">cancelar</button>
        </form>
      ) : (
        <h1 className="flex items-center gap-3 text-title">
          <span className="min-w-0 truncate">{name}</span>
          <button type="button" onClick={() => setEditing(true)} className="shrink-0 rounded-pill p-2 text-metal-600 hover:bg-stone-200 hover:text-ink" aria-label="Renomear"><Pencil size={18} /></button>
        </h1>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {name !== autoName && !editing && (
          <button type="button" disabled={busy} onClick={() => save({ name: null })} className="chip cursor-pointer gap-1.5 hover:bg-stone-200"><RotateCcw size={11} /> voltar pro nome original: {autoName}</button>
        )}
        <button type="button" disabled={busy} onClick={() => save({ hidden: !hidden })} className="chip cursor-pointer gap-1.5 hover:bg-stone-200">
          {hidden ? <><Eye size={11} /> mostrar de novo</> : <><EyeOff size={11} /> esconder do mapa e das tags</>}
        </button>
      </div>
    </div>
  )
}
