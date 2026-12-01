// Avatar da pessoa: foto (de qualquer fonte unida) ou iniciais. Sem hooks: serve em server e client.
import { initials } from '@/lib/initials'

export function Avatar({ name, photoId, tier, size = 34, className = '' }: { name: string | null; photoId?: number | null; tier?: string; size?: number; className?: string }) {
  return (
    <span className={`map-avatar ${className}`} data-tier={tier} data-photo={photoId ? '' : undefined} style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}>
      {photoId ? <img src={`/api/photo/${photoId}`} alt="" loading="lazy" /> : initials(name ?? '?')}
    </span>
  )
}
