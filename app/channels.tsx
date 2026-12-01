// Conexões com uma pessoa, canal por canal (lib/channels.ts). Sem hooks: serve no servidor e no cliente.
import { ArrowUpRight } from 'lucide-react'
import type { Channel } from '@/lib/channels'

function Logo({ c, size = 36 }: { c: Channel; size?: number }) {
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-[10px] border border-border bg-stone-50" style={{ width: size, height: size }}>
      <img src={`/logos/${c.logo}`} alt="" style={{ width: size * 0.5, height: size * 0.5 }} />
    </span>
  )
}

function ExternalLink({ link, compact }: { link: NonNullable<Channel['link']>; compact?: boolean }) {
  const external = link.href.startsWith('http')
  return (
    <a href={link.href} target={external ? '_blank' : undefined} rel={external ? 'noreferrer' : undefined}
      className={`btn shrink-0 gap-1.5 ${compact ? '!px-2.5 !py-1 !text-[11px]' : '!py-1.5'}`}>
      {link.label}{external && <ArrowUpRight size={12} />}
    </a>
  )
}

/** Cards grandes, pra página do perfil. */
export function ChannelCards({ channels }: { channels: Channel[] }) {
  if (!channels.length) return null
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {channels.map((c) => (
        <div key={`${c.kind}:${c.contactId}`} className="panel flex flex-col gap-3 !rounded-md p-4">
          <div className="flex items-start gap-3">
            <Logo c={c} />
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-medium text-ink">{c.label}</div>
              <div className="text-[14px] text-metal-700">{c.summary}</div>
            </div>
          </div>
          {c.details.length > 0 && <div className="label space-y-0.5 !text-[12px]">{c.details.map((d) => <div key={d} className="truncate">{d}</div>)}</div>}
          {c.link && <div className="mt-auto"><ExternalLink link={c.link} /></div>}
        </div>
      ))}
    </div>
  )
}

/** Linhas compactas, pro inspector do mapa. */
export function ChannelList({ channels }: { channels: Channel[] }) {
  if (!channels.length) return null
  return (
    <ul className="space-y-1.5">
      {channels.map((c) => (
        <li key={`${c.kind}:${c.contactId}`} className="flex items-center gap-2.5">
          <Logo c={c} size={28} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] text-ink">{c.label}</span>
            <span className="label block truncate !text-[11px]">{c.summary}</span>
          </span>
          {c.link && <ExternalLink link={c.link} compact />}
        </li>
      ))}
    </ul>
  )
}
