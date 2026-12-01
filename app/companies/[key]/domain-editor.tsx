'use client'
import { Check, Pencil } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { logoProviders } from '@/lib/logo-sources'

const SOURCE: Record<string, string> = { placeholder: 'não é uma empresa (ex.: Stealth, Autônomo)', manual: 'definido por você', dicionario: 'empresa conhecida', email: 'email corporativo de quem trabalha lá' }

/** Domínio da empresa: é o que garante o logo certo (e corrige quando o provedor erra pelo nome). */
export default function DomainEditor({ companyKey, domain, source }: { companyKey: string; domain: string | null; source: string | null }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(domain === 'none' ? '' : domain ?? '')
  const [busy, setBusy] = useState(false)
  async function save(d: string | null) {
    setBusy(true)
    try {
      const r = await fetch(`/api/companies/${encodeURIComponent(companyKey)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ domain: d }) })
      if (!r.ok) throw new Error((await r.json()).error)
      setEditing(false)
      router.refresh()
    } catch (e) {
      alert(`não deu: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }
  const noProvider = !logoProviders.brandfetch && !logoProviders.logoDev
  if (editing) {
    return (
      <form className="flex max-w-lg items-center gap-2" onSubmit={(e) => { e.preventDefault(); save(value.trim() || null) }}>
        <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="ex.: btgpactual.com" className="field min-w-0 flex-1 !py-1.5 font-mono !text-[13px]" />
        <button type="submit" disabled={busy} className="btn !py-1"><Check size={13} /></button>
        <button type="button" disabled={busy} onClick={() => save('none')} className="btn !py-1" title="Não mostrar logo">sem logo</button>
        <button type="button" onClick={() => setEditing(false)} className="label hover:text-ink">cancelar</button>
      </form>
    )
  }
  return (
    <div className="label flex flex-wrap items-center gap-2">
      domínio: {domain && domain !== 'none' ? <span className="text-ink">{domain}</span> : domain === 'none' ? 'sem logo' : 'desconhecido (logo pelo nome)'}
      {source && domain !== 'none' && <span>· {SOURCE[source] ?? source}</span>}
      <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1 rounded-pill px-2 py-0.5 hover:bg-stone-200 hover:text-ink"><Pencil size={11} /> {domain ? 'trocar' : 'definir'}</button>
      {source === 'manual' && <button type="button" disabled={busy} onClick={() => save(null)} className="hover:text-ink">voltar pro automático</button>}
      {noProvider && <span>· sem provedor de logo configurado (.env.local)</span>}
    </div>
  )
}
