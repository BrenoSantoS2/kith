'use client'
import { ChevronDown, Search } from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import type { AtlasPerson } from '@/lib/profile'
import { Avatar } from '../avatar'

const Atlas = dynamic(() => import('./atlas'), { ssr: false, loading: () => <div className="kp-map kp-map--loading" /> })

const LOGO: Record<string, string> = { whatsapp: 'whatsapp.svg', linkedin: 'linkedin.svg', google: 'google.svg', instagram: 'instagram.svg', vcard: 'apple.svg', agenda: 'contacts.svg', granola: 'granola.png', imessage: 'messages.png', calls: 'phone.png', telegram: 'telegram.svg', messenger: 'messenger.svg', macmail: 'mail.png', maccal: 'calendar.png', fireflies: 'fireflies.png', fathom: 'fathom.png', outlook: 'outlook.png' }
const TIER: Record<string, string> = { proximo: 'próximo', conhecido: 'conhecido' }
const PAGE = 100

export default function ProfileBody({ people, circles }: { people: AtlasPerson[]; circles: { key: string; name: string; n: number }[] }) {
  const [city, setCity] = useState<string | null>(null)
  const [circle, setCircle] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [shown, setShown] = useState(PAGE)

  const placed = useMemo(() => people.filter((p) => p.place), [people])
  const cities = useMemo(() => {
    const m = new Map<string, { key: string; label: string; n: number }>()
    for (const p of placed) {
      const pl = p.place!
      const c = m.get(pl.key) ?? { key: pl.key, label: pl.region && pl.precise ? `${pl.city}, ${pl.region}` : pl.city, n: 0 }
      c.n++
      m.set(pl.key, c)
    }
    return [...m.values()].sort((a, b) => b.n - a.n)
  }, [placed])
  const countries = useMemo(() => new Set(placed.map((p) => p.place!.country)).size, [placed])

  const onMap = useMemo(() => placed.filter((p) => (!circle || p.circles.includes(circle)) && (!city || p.place!.key === city)), [placed, circle, city])
  const list = useMemo(() => {
    const t = q.trim().toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
    const fold = (s: string | null) => (s ?? '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
    return people.filter((p) =>
      (!circle || p.circles.includes(circle)) && (!city || p.place?.key === city) &&
      (!t || fold(`${p.name} ${p.company} ${p.position} ${p.place?.city}`).includes(t)))
  }, [people, circle, city, q])

  const pick = (fn: () => void) => { fn(); setShown(PAGE) }

  return (
    <>
      <section className="kp-section">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-[28px] font-semibold tracking-[-0.03em] text-ink">Mapa da rede</h2>
            <p className="mt-1 text-[15px] text-metal-600">
              {placed.length.toLocaleString('pt-BR')} pessoas no mapa · {cities.length} cidades · {countries} {countries === 1 ? 'país' : 'países'}
              <span className="label ml-2 !text-[12px]" title="Localização pelo DDD ou código do país do telefone. Quem não tem telefone na sua rede (a maioria do LinkedIn) fica fora do mapa, mas está na lista abaixo.">· pelo DDD do telefone</span>
            </p>
          </div>
          <label className="kp-select">
            <span className="truncate">{city ? cities.find((c) => c.key === city)?.label : 'Todas as cidades'}</span>
            <ChevronDown size={15} />
            <select value={city ?? ''} onChange={(e) => pick(() => setCity(e.target.value || null))} aria-label="Cidade">
              <option value="">Todas as cidades</option>
              {cities.map((c) => <option key={c.key} value={c.key}>{c.label} ({c.n})</option>)}
            </select>
          </label>
        </div>

        <div className="kp-atlas">
          <Atlas people={onMap} focusKey={`${city ?? ''}|${circle ?? ''}`} />
          <aside className="kp-circles">
            <button type="button" data-active={!circle || undefined} onClick={() => pick(() => setCircle(null))}>Todas as conexões</button>
            {circles.map((c) => (
              <button key={c.key} type="button" data-active={circle === c.key || undefined} onClick={() => pick(() => setCircle(circle === c.key ? null : c.key))}>
                <span className="truncate">{c.name}</span><span className="kp-circles__n">{c.n}</span>
              </button>
            ))}
            <p className="label mt-3 px-3 !text-[12px] leading-snug">Os círculos com mais gente no mapa. Clique pra ver só eles.</p>
          </aside>
        </div>
      </section>

      <section className="kp-section">
        <h2 className="text-[28px] font-semibold tracking-[-0.03em] text-ink">Conexões</h2>
        <div className="kp-table">
          <div className="kp-search">
            <Search size={17} className="text-metal-600" />
            <input value={q} onChange={(e) => pick(() => setQ(e.target.value))} placeholder="Buscar pessoas, empresas, cidades…" />
            <span className="label shrink-0 !text-[12px]">{list.length.toLocaleString('pt-BR')}</span>
          </div>
          <div className="kp-row kp-row--head">
            <span>Nome</span><span>Local</span><span>Fontes</span><span>Proximidade</span>
          </div>
          {list.slice(0, shown).map((p) => (
            <Link key={p.id} href={`/contacts/${p.id}`} className="kp-row">
              <span className="flex min-w-0 items-center gap-3">
                <Avatar name={p.name} photoId={p.photoId} tier={p.tier} size={36} />
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-medium text-ink">{p.name}</span>
                  <span className="label block truncate !text-[12px]">{[p.position, p.company].filter(Boolean).join(' · ') || '—'}</span>
                </span>
              </span>
              <span className="truncate text-[14px] text-metal-700">{p.place ? (p.place.precise && p.place.region ? `${p.place.city}, ${p.place.region}` : p.place.city) : <span className="text-border-strong">—</span>}</span>
              <span className="flex items-center gap-1">{p.sources.map((s) => LOGO[s] && <img key={s} src={`/logos/${LOGO[s]}`} alt={s} title={s} className="size-4" />)}</span>
              <span><span className="chip !py-0.5 !text-[12px]" data-tier={p.tier}>{TIER[p.tier] ?? p.tier}</span></span>
            </Link>
          ))}
          {list.length > shown && <button type="button" className="kp-more" onClick={() => setShown((n) => n + PAGE * 2)}>mostrar mais ({(list.length - shown).toLocaleString('pt-BR')})</button>}
          {!list.length && <div className="label px-6 py-12 text-center">ninguém com esse filtro</div>}
        </div>
      </section>
    </>
  )
}
