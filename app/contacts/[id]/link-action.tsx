'use client'
import { Check, Undo2, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

const ICON = { same: Check, different: X, separate: Undo2 } as const

/** Botão que grava "mesma pessoa?" e recarrega a página. */
export default function LinkAction({ a, b, kind, label, primary }: { a: number; b: number; kind: 'same' | 'different' | 'separate'; label: string; primary?: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const Icon = ICON[kind]
  return (
    <button type="button" disabled={busy} className={`btn gap-1.5 !py-1 ${primary ? 'btn-primary' : ''}`}
      onClick={async () => {
        setBusy(true)
        try {
          const r = await fetch('/api/matches', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ a, b, decision: kind === 'same' ? 'same' : 'different' }) })
          if (!r.ok) throw new Error((await r.json()).error)
          router.refresh()
        } catch (e) {
          alert(`não deu: ${(e as Error).message}`)
        } finally {
          setBusy(false)
        }
      }}>
      <Icon size={12} /> {busy ? '…' : label}
    </button>
  )
}
