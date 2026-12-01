'use client'
// Botão de confirmar com loader de pixels e check.
import { Check } from 'lucide-react'
import './status-button.css'

export type Status = 'idle' | 'processing' | 'success'

const pixelDelays = Array.from({ length: 16 }, (_, i) => Math.hypot(Math.floor(i / 4) - 1.5, (i % 4) - 1.5) * 0.12)

export function StatusButton({ status, labels, onClick, disabled, className = '' }: {
  status: Status; labels: Record<Status, string>; onClick: () => void; disabled?: boolean; className?: string
}) {
  return (
    <button type="button" data-state={status} aria-busy={status === 'processing'} disabled={disabled && status === 'idle'}
      onClick={() => { if (status === 'idle') onClick() }} className={`ksb btn btn-primary ${className}`}>
      <span aria-hidden className="ksb__slot">
        <span className="ksb__pixels">{pixelDelays.map((d, i) => <span key={i} style={{ animationDelay: `${d}s` }} />)}</span>
        <Check strokeWidth={2.6} className="ksb__check" />
      </span>
      <span className="ksb__icon" aria-hidden><Check size={13} /></span>
      <span key={status} className="ksb__label" aria-live="polite">{labels[status]}</span>
    </button>
  )
}
