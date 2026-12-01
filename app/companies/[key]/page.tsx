import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getDb } from '@/db'
import { FUNCTIONS, SECTORS, SENIORITY, SUBSECTORS } from '@/db/classify'
import { loadCompany } from '@/lib/companies'
import { Avatar } from '../../avatar'
import { SourceBadge, fmtDate } from '../../ui'
import SectorSelect from '../sector-select'
import CompanyLogo from '../../company-logo'
import DomainEditor from './domain-editor'

export const dynamic = 'force-dynamic'
const TIER: Record<string, string> = { proximo: 'próximo', conhecido: 'conhecido', periferia: 'periferia' }

export default async function CompanyPage({ params }: { params: Promise<{ key: string }> }) {
  const c = loadCompany(getDb(), decodeURIComponent((await params).key))
  if (!c) notFound()
  const enc = encodeURIComponent(c.key)
  return (
    <div className="space-y-8">
      <div>
        <div className="label mb-2"><Link href="/map" className="hover:text-ink">kith / mapa</Link> / {SECTORS[c.sector as keyof typeof SECTORS]}</div>
        <div className="flex items-center gap-4">
          <CompanyLogo name={c.name} logoFile={c.logoFile} domain={c.domain} size={56} />
          <h1 className="text-title">{c.name}</h1>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <SectorSelect companyKey={c.key} sector={c.sector} subsector={c.subsector} edited={c.edited} />
          <span className="label">{c.people} pessoas · {c.close} próximos · {c.decisionMakers} decisores</span>
          <Link href={`/map?focus=company:${enc}`} className="btn ml-2 !py-1">ver no mapa</Link>
        </div>
        <div className="mt-3"><DomainEditor companyKey={c.key} domain={c.domain} source={c.domainSource} /></div>
      </div>

      <div className="panel">
        <table className="w-full">
          <thead className="bg-stone-200">
            <tr className="border-b border-border text-left font-mono text-label uppercase tracking-wide text-metal-600">
              <th className="px-5 py-3 font-normal">pessoa</th><th className="px-5 py-3 font-normal">cargo</th><th className="px-5 py-3 font-normal">nível</th>
              <th className="px-5 py-3 font-normal">camada</th><th className="px-5 py-3 font-normal">quem te apresenta</th><th className="px-5 py-3 font-normal">última</th>
            </tr>
          </thead>
          <tbody>
            {c.members.map((p) => (
              <tr key={p.id} className="border-b border-line last:border-0 hover:bg-stone-100">
                <td className="px-5 py-2.5">
                  <Link href={`/contacts/${p.id}`} className="flex items-center gap-3 text-[15px] font-medium text-ink hover:underline">
                    <Avatar name={p.name} photoId={p.photoId} tier={p.tier} size={32} />
                    <span>{p.name}<span className="ml-2 inline-flex gap-1 align-middle">{p.sources.map((s) => <SourceBadge key={s} source={s} />)}</span></span>
                  </Link>
                </td>
                <td className="max-w-72 px-5 py-2.5 text-[14px]">{p.position}<div className="label !text-[11px]">{p.func ? FUNCTIONS[p.func as keyof typeof FUNCTIONS] : ''}</div></td>
                <td className="px-5 py-2.5 text-[13px]">{p.seniority ? SENIORITY[p.seniority as keyof typeof SENIORITY] : '—'}</td>
                <td className="px-5 py-2.5"><span className="chip !py-0.5" data-tier={p.tier}>{TIER[p.tier]}</span></td>
                <td className="px-5 py-2.5 text-[13px]">
                  {p.tier === 'proximo' ? <span className="label">você fala direto</span> : p.introducers.length === 0 ? <span className="text-border-strong">·</span> : (
                    <div className="space-y-1">
                      {p.introducers.map((i) => (
                        <Link key={i.id} href={`/contacts/${i.id}`} className="flex items-center gap-2 hover:underline">
                          <Avatar name={i.name} photoId={i.photoId} tier="proximo" size={20} /> {i.name} <span className="label !text-[11px]">{i.via}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </td>
                <td className="data px-5 py-2.5">{p.last ? fmtDate(p.last) : <span className="text-border-strong">·</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {c.subsector && <p className="label">subsetor: {SUBSECTORS[c.subsector]}</p>}
    </div>
  )
}
