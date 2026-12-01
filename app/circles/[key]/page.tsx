import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getDb } from '@/db'
import { loadCircle } from '@/lib/circles'
import { toneFor } from '@/lib/map-graph'
import { SourceBadge, fmtDate } from '../../ui'
import { Avatar } from '../../avatar'
import CircleActions from './circle-actions'

export const dynamic = 'force-dynamic'

const TIER: Record<string, string> = { proximo: 'próximo', conhecido: 'conhecido', periferia: 'periferia' }
const KIND: Record<string, string> = { grupos: 'círculo', empresa: 'empresa', comunidade: 'comunidade' }

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="font-mono text-label text-on-dark-muted">{label}</div>
      <div className="mt-1 font-mono text-lead tabular-nums text-on-dark">{value}</div>
    </div>
  )
}

export default async function CirclePage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params
  const c = loadCircle(getDb(), decodeURIComponent(key))
  if (!c) notFound()
  const enc = encodeURIComponent(c.key)
  const byTier = (t: string) => c.members.filter((m) => m.tier === t).length

  return (
    <div className="space-y-10">
      <div>
        <div className="label mb-3 flex items-center gap-2">
          <Link href="/map" className="hover:text-ink">kith / mapa</Link> /
          <span className="size-2 rounded-pill" style={{ background: toneFor(c.key) }} /> {KIND[c.kind]}
          {c.hidden && <span className="chip !py-0 !text-[11px]">escondido</span>}
        </div>
        <CircleActions circleKey={c.key} name={c.name} autoName={c.autoName} hidden={c.hidden} />
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href={`/map?focus=circle:${enc}`} className="btn btn-primary">ver no mapa</Link>
        </div>
      </div>

      <div className="bg-metal signal-hairline grid grid-cols-2 gap-8 rounded-md px-8 py-6 shadow-dark md:grid-cols-5">
        <Stat label="pessoas" value={c.size} />
        <Stat label="próximos / conhecidos" value={<>{byTier('proximo')}<span className="text-on-dark-muted"> / </span>{byTier('conhecido')}</>} />
        <Stat label="mensagens" value={c.msgTotal} />
        <Stat label="suas" value={c.msgOut} />
        <Stat label="última" value={fmtDate(c.last)} />
      </div>

      {c.threads.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-item">{c.threads.length > 1 ? `${c.threads.length} grupos neste círculo` : 'Grupo'}</h2>
          <div className="panel">
            <table className="w-full">
              <thead className="bg-stone-200">
                <tr className="border-b border-border text-left font-mono text-label uppercase tracking-wide text-metal-600">
                  <th className="px-6 py-3 font-normal">grupo</th><th className="px-6 py-3 font-normal">fonte</th>
                  <th className="px-6 py-3 text-right font-normal">membros</th><th className="px-6 py-3 text-right font-normal">msgs</th><th className="px-6 py-3 font-normal">última</th>
                </tr>
              </thead>
              <tbody>
                {c.threads.map((t) => (
                  <tr key={t.id} className="border-b border-line last:border-0">
                    <td className="px-6 py-3 text-[15px] text-ink">{t.title ?? '—'}</td>
                    <td className="px-6 py-3"><SourceBadge source={t.source} /></td>
                    <td className="data px-6 py-3 text-right">{t.members}</td>
                    <td className="data px-6 py-3 text-right">{t.msgs}</td>
                    <td className="data px-6 py-3">{fmtDate(t.last)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="space-y-4">
        <h2 className="text-item">Pessoas <span className="label ml-2 font-normal">{c.members.length}</span></h2>
        <div className="panel">
          <table className="w-full">
            <thead className="bg-stone-200">
              <tr className="border-b border-border text-left font-mono text-label uppercase tracking-wide text-metal-600">
                <th className="px-6 py-3 font-normal">nome</th><th className="px-6 py-3 font-normal">camada</th>
                <th className="px-6 py-3 text-right font-normal">msgs aqui</th><th className="px-6 py-3 text-right font-normal">msgs total</th>
                <th className="px-6 py-3 font-normal">outros círculos</th><th className="px-6 py-3 font-normal">última</th>
              </tr>
            </thead>
            <tbody>
              {c.members.map((m) => {
                const others = (m.circles ? (JSON.parse(m.circles) as string[]) : []).filter((n) => n !== c.name)
                return (
                  <tr key={m.id} className="border-b border-line last:border-0 hover:bg-stone-100">
                    <td className="px-6 py-2.5">
                      <Link href={`/contacts/${m.id}`} className="flex items-center gap-3 text-[15px] font-medium text-ink hover:underline">
                        <Avatar name={m.name} photoId={m.photoId} tier={m.tier} size={30} />{m.name ?? '—'}
                      </Link>
                    </td>
                    <td className="px-6 py-2.5"><span className="chip !py-0.5" data-tier={m.tier}>{TIER[m.tier]}</span></td>
                    <td className="data px-6 py-2.5 text-right">{m.msgs || <span className="text-border-strong">·</span>}</td>
                    <td className="data px-6 py-2.5 text-right">{m.msgTotal || <span className="text-border-strong">·</span>}</td>
                    <td className="max-w-80 truncate px-6 py-2.5 text-[14px]">{others.join(' · ')}</td>
                    <td className="data px-6 py-2.5">{m.last ? fmtDate(m.last) : <span className="text-border-strong">·</span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
