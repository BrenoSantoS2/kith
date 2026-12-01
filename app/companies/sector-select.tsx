'use client'
import { ChevronDown } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { SECTORS, SUBSECTORS } from '@/db/classify'

const FIN_SUBS = ['banco', 'gestora', 'vc', 'fintech', 'wealth']
const EDU_SUBS = ['universidade', 'entidade']

/** Corrige o setor de uma empresa (vale pra todo mundo que trabalha lá, pra sempre). */
export default function SectorSelect({ companyKey, sector, subsector, edited, onDone }: { companyKey: string; sector: string; subsector: string | null; edited: boolean; onDone?: () => void }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const value = subsector ? `${sector}:${subsector}` : sector
  async function save(v: string) {
    setBusy(true)
    try {
      const [s, sub] = v === '' ? [null, null] : v.split(':')
      const r = await fetch(`/api/companies/${encodeURIComponent(companyKey)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sector: s, subsector: sub ?? null }) })
      if (!r.ok) throw new Error((await r.json()).error)
      onDone?.()
      router.refresh()
    } catch (e) {
      alert(`não deu: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }
  const label = SECTORS[sector as keyof typeof SECTORS] + (subsector ? ` · ${SUBSECTORS[subsector]}` : '')
  return (
    <span className="flex w-full max-w-[22rem] min-w-0 items-center gap-1.5">
      {/* O que aparece é um rótulo comum (corta com …); o <select> nativo fica invisível por cima só
          pra abrir a lista. Assim a largura nunca depende da opção mais longa. */}
      <span title={label}
        className={`relative flex h-7 min-w-0 flex-1 items-center overflow-hidden rounded-pill border bg-stone-50 pr-7 pl-2.5 font-mono text-[12px] ${edited ? 'border-metal-600' : 'border-border-strong'} ${sector === 'outros' ? 'text-metal-600' : 'text-ink'} ${busy ? 'opacity-60' : ''}`}>
        <span className="block min-w-0 truncate">{label}</span>
        <ChevronDown size={13} className="pointer-events-none absolute right-2.5 text-metal-600" />
        <select value={value} disabled={busy} onChange={(e) => save(e.target.value)} onClick={(e) => e.stopPropagation()} aria-label="Setor da empresa"
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
          {Object.entries(SECTORS).map(([k, l]) => {
            const subs = k === 'financas' ? FIN_SUBS : k === 'educacao' ? EDU_SUBS : k === 'tech' ? ['bigtech', 'startup'] : []
            return subs.length
              ? <optgroup key={k} label={l}>{[<option key={k} value={k}>{l}</option>, ...subs.map((x) => <option key={x} value={`${k}:${x}`}>{l} · {SUBSECTORS[x]}</option>)]}</optgroup>
              : <option key={k} value={k}>{l}</option>
          })}
        </select>
      </span>
      {edited && <button type="button" disabled={busy} onClick={(e) => { e.stopPropagation(); save('') }} className="label shrink-0 !text-[11px] hover:text-ink" title="Voltar pro automático">auto</button>}
    </span>
  )
}
