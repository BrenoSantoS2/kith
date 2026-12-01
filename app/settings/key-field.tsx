'use client'
import { Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'

/** Campo da chave: escondido por padrão (olho mostra), sem autocomplete nem corretor. */
export function KeyField({ value, onChange, placeholder, autoFocus }: { value: string; onChange: (v: string) => void; placeholder: string; autoFocus?: boolean }) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative min-w-0 flex-1">
      <input type={show ? 'text' : 'password'} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} data-1p-ignore data-lpignore="true"
        name="anthropic-key" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoFocus={autoFocus}
        className="w-full rounded-pill border border-border bg-stone-50 py-2.5 pr-11 pl-4 font-mono text-[14px] outline-none focus:border-border-strong" />
      <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Esconder chave' : 'Mostrar chave'} title={show ? 'Esconder' : 'Mostrar'}
        className="absolute top-1/2 right-2 -translate-y-1/2 rounded-pill p-1.5 text-metal-600 hover:bg-stone-100 hover:text-ink">
        {show ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  )
}
