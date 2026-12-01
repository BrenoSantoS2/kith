import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Fragment } from 'react'
import { getDb } from '@/db'
import { toneFor } from '@/lib/map-graph'
import { SourceBadge, fmtDate } from '../../ui'
import LinkAction from './link-action'
import MergeSearch from './merge-search'
import { FUNCTIONS, SECTORS, SENIORITY, SUBSECTORS } from '@/db/classify'
import { introducersFor } from '@/lib/companies'
import { Avatar } from '../../avatar'
import CompanyLogo from '../../company-logo'
import { ChannelCards } from '../../channels'
import { loadChannels } from '@/lib/channels'

const TIER: Record<string, string> = { proximo: 'próximo', conhecido: 'conhecido', periferia: 'periferia' }

function logoOf(db: ReturnType<typeof getDb>, key: string) {
  return (db.prepare(`SELECT logo_file logoFile, domain FROM company WHERE key = ?`).get(key) as { logoFile: string | null; domain: string | null } | undefined) ?? {}
}

function CircleChip({ k, name }: { k: string; name: string }) {
  return (
    <Link href={`/circles/${encodeURIComponent(k)}`} className="chip hover:bg-stone-200">
      <span className="size-2 rounded-pill" style={{ background: toneFor(k) }} />{name}
    </Link>
  )
}

export const dynamic = 'force-dynamic'

type Contact = Record<string, string | number | null> & { id: number; source: string; extra_json: string }

const fmtExtra = (v: unknown) => (typeof v === 'boolean' ? (v ? 'sim' : 'não') : typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? fmtDate(v) : String(v))

const METHOD: Record<string, string> = { nome: 'unido pelo nome', telefone: 'unido pelo telefone', email: 'unido pelo email', confirmado: 'confirmado por você' }

function SourceCard({ c, primary, personId, link }: { c: Contact; primary: boolean; personId: number; link?: 'linked' | 'related' }) {
  const db = getDb()
  const phones = db.prepare(`SELECT raw, e164 FROM contact_phone WHERE contact_id = ?`).all(c.id) as { raw: string; e164: string | null }[]
  const emails = db.prepare(`SELECT email FROM contact_email WHERE contact_id = ?`).pluck().all(c.id) as string[]
  const extra = Object.entries(JSON.parse(c.extra_json || '{}')).filter(([k, v]) => v != null && v !== '' && !['phone_types', 'photo'].includes(k))
  const fields: [string, unknown][] = [
    ['nome', c.display_name], ['empresa', c.company], ['cargo', c.position], ['handle', c.handle && `@${c.handle}`],
    ['telefones', phones.map((p) => p.e164 ?? p.raw).join('\n')], ['emails', emails.join('\n')],
    ['perfil', c.profile_url], ['conectado em', c.connected_on && fmtDate(String(c.connected_on))], ['id na fonte', c.source_id],
    ...extra.map(([k, v]) => [k.replace(/_/g, ' '), fmtExtra(v)] as [string, unknown]),
  ]
  return (
    <div className="panel min-w-80 flex-1 !rounded-md">
      <div className="panel-head flex items-center justify-between !normal-case">
        <SourceBadge source={c.source} />
        {primary ? <span>principal</span> : link === 'linked'
          ? <span className="flex items-center gap-3">{METHOD[String(c.link_method)] ?? 'unido'}<LinkAction a={personId} b={c.id} kind="separate" label="separar" /></span>
          : <span className="flex items-center gap-3">mesmo telefone/email<LinkAction a={personId} b={c.id} kind="same" label="unir" /></span>}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6">
        {fields.filter(([, v]) => v).map(([k, v]) => (
          <Fragment key={k}>
            <dt className="label border-b border-line py-2.5 pl-6">{k}</dt>
            <dd className="data whitespace-pre-line break-all border-b border-line py-2.5 pr-6 text-ink">{String(v)}</dd>
          </Fragment>
        ))}
      </dl>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="font-mono text-label text-on-dark-muted">{label}</div>
      <div className="mt-1 font-mono text-lead tabular-nums text-on-dark">{value}</div>
    </div>
  )
}

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const db = getDb()
  const c = db.prepare(`SELECT * FROM contact WHERE id = ?`).get(Number(id)) as Contact | undefined
  if (!c) notFound()
  const s = db.prepare(`SELECT * FROM contact_stats WHERE contact_id = ?`).get(c.id) as Record<string, number | string | null> | undefined
  // registro unido a outro: a página da pessoa é a do principal
  if (s?.person_id && s.person_id !== c.id) redirect(`/contacts/${s.person_id}`)
  const linked = db.prepare(`SELECT c.*, s.link_method FROM contact c JOIN contact_stats s ON s.contact_id = c.id WHERE s.person_id = ? AND c.id != ? ORDER BY c.source`).all(c.id, c.id) as Contact[]
  const ids = JSON.stringify([c.id, ...linked.map((x) => x.id)])
  const candidates = db.prepare(`
    SELECT m.a_id, m.b_id, m.score, m.reason, o.id other_id, o.display_name other_name, o.source other_source, o.company other_company, o.position other_position
    FROM match_candidate m JOIN contact o ON o.id = CASE WHEN m.a_id IN (SELECT value FROM json_each(@ids)) THEN m.b_id ELSE m.a_id END
    WHERE m.a_id IN (SELECT value FROM json_each(@ids)) OR m.b_id IN (SELECT value FROM json_each(@ids)) ORDER BY m.score DESC`).all({ ids }) as
    { a_id: number; b_id: number; score: number; reason: string; other_id: number; other_name: string | null; other_source: string; other_company: string | null; other_position: string | null }[]
  const own = [] as { key: string; name: string; kind: string }[]
  const circles = db.prepare(`
    SELECT ci.key, ci.name, ci.kind FROM circle_member cm JOIN circle ci ON ci.id = cm.circle_id LEFT JOIN circle_label l ON l.key = ci.key
    WHERE cm.contact_id = ? AND COALESCE(l.hidden, 0) = 0 ORDER BY ci.kind = 'comunidade', cm.weight DESC`).all(c.id) as { key: string; name: string; kind: string }[]
  own.push(...circles.filter((x) => x.kind !== 'comunidade'))
  const months = db.prepare(`
    SELECT substr(timestamp, 1, 7) m, sum(direction = 'in') inn, sum(direction = 'out') out
    FROM interaction WHERE contact_id IN (SELECT value FROM json_each(?)) GROUP BY m ORDER BY m`).all(ids) as { m: string; inn: number; out: number }[]
  const max = Math.max(1, ...months.map((x) => x.inn + x.out))
  const threads = db.prepare(`
    SELECT t.id, t.source, t.title, t.is_group, t.member_count, max(tm.active) active,
      (SELECT count(*) FROM interaction i WHERE i.thread_id = t.id) msgs,
      (SELECT max(timestamp) FROM interaction i WHERE i.thread_id = t.id) last
    FROM thread_member tm JOIN thread t ON t.id = tm.thread_id WHERE tm.contact_id IN (SELECT value FROM json_each(?)) GROUP BY t.id ORDER BY last DESC`).all(ids) as any[]
  // Mesmo telefone/email mas não unido (ex.: duplicata na mesma fonte, ou você separou).
  const related = db.prepare(`
    SELECT DISTINCT c2.* FROM contact c2 JOIN contact_stats s2 ON s2.contact_id = c2.id
    WHERE c2.id != @id AND COALESCE(s2.person_id, c2.id) != @id AND c2.id IN (
      SELECT p2.contact_id FROM contact_phone p1 JOIN contact_phone p2 ON p2.match_key = p1.match_key WHERE p1.contact_id = @id AND p1.match_key IS NOT NULL
      UNION SELECT e2.contact_id FROM contact_email e1 JOIN contact_email e2 ON e2.email = e1.email WHERE e1.contact_id = @id)`).all({ id: c.id }) as Contact[]

  const photoId = (s?.photo_id as number | null) ?? [c, ...linked, ...related].find((x) => JSON.parse(x.extra_json || '{}').photo)?.id
  const company = (s?.company as string | null) ?? c.company
  const pro = [
    s?.sector && s.sector !== 'outros' ? SECTORS[s.sector as keyof typeof SECTORS] : null,
    s?.subsector ? SUBSECTORS[s.subsector as string] : null,
    s?.func && s.func !== 'outros' ? FUNCTIONS[s.func as keyof typeof FUNCTIONS] : null,
    s?.seniority ? SENIORITY[s.seniority as keyof typeof SENIORITY] : null,
  ].filter(Boolean) as string[]
  const channels = loadChannels(db, c.id)
  const intros = s && s.tier !== 'proximo' && !s.is_self ? introducersFor(db, c.id, (s.company_key as string | null) ?? null, 4) : []
  const position = (s?.position as string | null) ?? c.position

  return (
    <div className="space-y-10">
      <div>
        <div className="label mb-2"><Link href="/map" className="hover:text-ink">kith / mapa</Link> / #{c.id}</div>
        <div className="flex items-center gap-5">
          {photoId ? <img src={`/api/photo/${photoId}`} alt="" className="size-20 rounded-md border border-border-strong object-cover" /> : <Avatar name={c.display_name as string | null} tier={s?.tier as string} size={64} />}
          <div>
            <h1 className="text-title">{c.display_name ?? '—'}</h1>
            {(company || position) && (
              <p className="mt-1 text-body">
                {position}{position && company && ' · '}
                {company && s?.company_key && <CompanyLogo name={String(company)} {...logoOf(db, String(s.company_key))} size={20} className="mr-1.5 align-[-4px]" />}
                {company && (s?.company_key ? <Link href={`/companies/${encodeURIComponent(String(s.company_key))}`} className="underline decoration-border-strong underline-offset-4 hover:decoration-ink">{company}</Link> : company)}
              </p>
            )}
            {pro.length > 0 && <p className="label mt-1">{pro.join(' · ')}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {s?.is_self ? <span className="chip" data-tier="proximo">você</span> : s && <span className="chip" data-tier={String(s.tier)}>{TIER[String(s.tier)] ?? s.tier}</span>}
              {own.slice(0, 10).map((x) => <CircleChip key={x.key} k={x.key} name={x.name} />)}
              {own.length > 10 && (
                <details className="contents">
                  <summary className="chip cursor-pointer list-none hover:bg-stone-200">+{own.length - 10} círculos</summary>
                  {own.slice(10).map((x) => <CircleChip key={x.key} k={x.key} name={x.name} />)}
                </details>
              )}
              {circles.some((x) => x.kind === 'comunidade') && <span className="label ml-1">+ {circles.filter((x) => x.kind === 'comunidade').length} comunidades</span>}
              {!s?.is_self && <Link href={`/map?focus=person:${c.id}`} className="btn ml-2 !py-1">ver no mapa</Link>}
              {!s?.is_self && <MergeSearch id={c.id as number} name={String(c.display_name ?? '—')} />}
            </div>
          </div>
        </div>
      </div>

      {s && (
        <div className="bg-metal signal-hairline grid grid-cols-2 gap-8 rounded-md px-8 py-6 shadow-dark md:grid-cols-5">
          <Stat label="mensagens" value={s.msg_total} />
          <Stat label="enviadas / recebidas" value={<>{s.msg_out}<span className="text-on-dark-muted"> / </span>{s.msg_in}</>} />
          <Stat label="primeira" value={fmtDate(s.first_interaction as string)} />
          <Stat label="última" value={fmtDate(s.last_interaction as string)} />
          <Stat label="grupos em comum" value={s.group_count} />
        </div>
      )}

      {channels.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-item">Conexões <span className="label ml-2 font-normal">{channels.length} {channels.length === 1 ? 'canal' : 'canais'}</span></h2>
          <ChannelCards channels={channels} />
        </section>
      )}

      {intros.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-item">Quem te apresenta</h2>
          <div className="flex flex-wrap gap-3">
            {intros.map((i) => (
              <Link key={i.id} href={`/contacts/${i.id}`} className="panel flex items-center gap-3 !rounded-md px-4 py-3 hover:border-metal-600">
                <Avatar name={i.name} photoId={i.photoId} tier="proximo" size={36} />
                <span><span className="block text-[15px] font-medium text-ink">{i.name}</span><span className="label !text-[12px]">{i.via}</span></span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {candidates.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-item">Pode ser a mesma pessoa <span className="label ml-2 font-normal">{candidates.length}</span></h2>
          <div className="panel">
            {candidates.map((m) => (
              <div key={`${m.a_id}|${m.b_id}`} className="flex flex-wrap items-center gap-4 border-b border-line px-6 py-3 last:border-0">
                <SourceBadge source={m.other_source} />
                <div className="min-w-0 flex-1">
                  <Link href={`/contacts/${m.other_id}`} className="text-[15px] font-medium text-ink hover:underline">{m.other_name ?? '—'}</Link>
                  <div className="label !text-[12px]">{[m.other_position, m.other_company].filter(Boolean).join(' · ')}{(m.other_position || m.other_company) && ' · '}{Math.round(m.score * 100)}% · {m.reason}</div>
                </div>
                <LinkAction a={m.a_id} b={m.b_id} kind="same" label="mesma pessoa" primary />
                <LinkAction a={m.a_id} b={m.b_id} kind="different" label="não" />
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-4">
        <h2 className="text-item">Fontes {linked.length > 0 && <span className="label ml-2 font-normal">{linked.length + 1} registros unidos nesta pessoa</span>}</h2>
        <div className="flex flex-wrap gap-4">
          <SourceCard c={c} primary personId={c.id} />
          {linked.map((x) => <SourceCard key={x.id} c={x} primary={false} personId={c.id} link="linked" />)}
          {related.map((x) => <SourceCard key={x.id} c={x} primary={false} personId={c.id} link="related" />)}
        </div>
      </section>

      {months.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-item">Interações por mês</h2>
          <div className="panel">
            <div className="panel-head flex gap-6">
              <span className="flex items-center gap-2"><span className="size-2.5 rounded-sm bg-metal-700" />enviadas</span>
              <span className="flex items-center gap-2"><span className="size-2.5 rounded-sm bg-border-strong" />recebidas</span>
              <span className="ml-auto">pico {max}/mês</span>
            </div>
            <div className="flex items-end gap-1.5 overflow-x-auto px-6 pt-6 pb-2">
              {months.map((x) => (
                <div key={x.m} className="flex w-7 shrink-0 flex-col items-center" title={`${x.m}: ${x.out} enviadas, ${x.inn} recebidas`}>
                  <div className="flex w-full flex-col justify-end gap-px" style={{ height: 140 }}>
                    {x.out > 0 && <div className="rounded-t-[3px] bg-metal-700" style={{ height: Math.max(2, (x.out / max) * 140) }} />}
                    {x.inn > 0 && <div className={`bg-border-strong ${x.out ? '' : 'rounded-t-[3px]'}`} style={{ height: Math.max(2, (x.inn / max) * 140) }} />}
                  </div>
                  <div className="mt-2 font-mono text-[10px] text-metal-600">{x.m.slice(2).replace('-', '.')}</div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {threads.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-item">Conversas e grupos em comum</h2>
          <div className="panel">
            <table className="w-full">
              <thead className="bg-stone-200">
                <tr className="border-b border-border text-left font-mono text-label uppercase tracking-wide text-metal-600">
                  <th className="px-6 py-3 font-normal">fonte</th><th className="px-6 py-3 font-normal">conversa</th>
                  <th className="px-6 py-3 font-normal">tipo</th><th className="px-6 py-3 text-right font-normal">msgs</th><th className="px-6 py-3 font-normal">última</th>
                </tr>
              </thead>
              <tbody>
                {threads.map((t) => (
                  <tr key={t.id} className="border-b border-line last:border-0">
                    <td className="px-6 py-3"><SourceBadge source={t.source} /></td>
                    <td className="px-6 py-3 text-[15px] text-ink">{t.title ?? '—'}</td>
                    <td className="data px-6 py-3">{t.is_group ? `grupo · ${t.member_count ?? '?'} membros${t.active ? '' : ' · saiu'}` : '1:1'}</td>
                    <td className="data px-6 py-3 text-right">{t.msgs}</td>
                    <td className="data px-6 py-3">{fmtDate(t.last)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
