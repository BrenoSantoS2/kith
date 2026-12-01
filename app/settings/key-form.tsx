'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { StatusButton, type Status } from '../status-button'
import { KeyField } from './key-field'

export default function KeyForm({ current, fromEnv }: { current: string | null; fromEnv: boolean }) {
  const [value, setValue] = useState('')
  const [saved, setSaved] = useState(current)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>('idle')
  const router = useRouter()

  async function save(key: string | null) {
    setBusy(true); setMsg(null)
    if (key) setStatus('processing')
    const [res] = await Promise.all([
      fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ anthropicKey: key }) }),
      new Promise((r) => setTimeout(r, key ? 200 : 0)),
    ])
    const body = (await res.json().catch(() => ({}))) as { error?: string; anthropicKey?: string | null }
    setBusy(false)
    if (!res.ok) { setStatus('idle'); setMsg({ ok: false, text: body.error ?? 'não deu pra salvar' }); return }
    setSaved(body.anthropicKey ?? null); setValue('')
    if (key) { setStatus('success'); setTimeout(() => setStatus('idle'), 1400) }
    else setMsg({ ok: true, text: 'chave removida' })
    router.refresh()
  }

  return (
    <div className="mt-5">
      {saved && (
        <div className="mb-3 flex items-center gap-3 text-[14px]">
          <span className="font-mono text-metal-700">{saved}</span>
          {fromEnv ? <span className="label">(do ANTHROPIC_API_KEY do ambiente)</span>
            : <button type="button" className="text-metal-600 underline" disabled={busy} onClick={() => save(null)}>remover</button>}
        </div>
      )}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (value.trim()) save(value.trim()) }}>
        <KeyField value={value} onChange={setValue} placeholder={saved ? 'trocar a chave: sk-ant-…' : 'sk-ant-…'} />
        <StatusButton className="shrink-0 self-stretch !px-5" status={status} disabled={busy || !value.trim()} onClick={() => { if (value.trim()) void save(value.trim()) }}
          labels={{ idle: 'Salvar', processing: 'salvando', success: 'salva' }} />
      </form>
      {msg && <p className={`mt-2 text-[14px] ${msg.ok ? 'text-metal-700' : 'text-danger'}`}>{msg.text}</p>}
    </div>
  )
}
