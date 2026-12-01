'use client'
// Logo da empresa: tenta cada provedor em ordem (lib/logo-sources.ts); se nenhum tiver, iniciais.
import { useState } from 'react'
import { initials } from '@/lib/initials'
import { logoSources, type LogoInput } from '@/lib/logo-sources'

export default function CompanyLogo({ size = 28, className = '', ...input }: LogoInput & { size?: number; className?: string }) {
  const sources = logoSources(input)
  const [i, setI] = useState(0)
  // provedor externo pode falhar na 1ª busca de um nome: tenta mais uma vez antes de passar pro próximo
  const [retried, setRetried] = useState(false)
  const base = sources[i]
  const src = base && retried && base.startsWith('http') ? `${base}${base.includes('?') ? '&' : '?'}retry=1` : base
  const onError = () => {
    if (!retried && base?.startsWith('http')) setTimeout(() => setRetried(true), 1200)
    else { setRetried(false); setI((n) => n + 1) }
  }
  return (
    <span className={`company-logo ${className}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }} title={input.name}>
      {src ? <img key={src} src={src} alt="" loading="lazy" decoding="async" data-white={/-white\.(svg|png)$/.test(src) || undefined} onError={onError} /> : initials(input.name)}
    </span>
  )
}
