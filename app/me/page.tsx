import { MapPin } from 'lucide-react'
import Link from 'next/link'
import { getDb } from '@/db'
import { loadProfile } from '@/lib/profile'
import { badgeFor } from '@/lib/source-badges'
import { Avatar } from '../avatar'
import { KithMark } from '../kith-mark'
import ProfileBody from './profile-body'
import './profile.css'

export const dynamic = 'force-dynamic'

const SOURCE_LABEL: Record<string, string> = { whatsapp: 'WhatsApp', linkedin: 'LinkedIn', google: 'Google', instagram: 'Instagram', vcard: 'iPhone', granola: 'Granola', imessage: 'iMessage', calls: 'Ligações', telegram: 'Telegram', messenger: 'Messenger', macmail: 'Mail', maccal: 'Agenda do Mac', fireflies: 'Fireflies', fathom: 'Fathom', outlook: 'Outlook' }

export default function ProfilePage() {
  const m = loadProfile(getDb())
  const name = m.linkedin?.name ?? m.self.name ?? 'Você'
  const current = m.linkedin?.positions.filter((p) => !p.finished).slice(0, 2) ?? []
  return (
    <div className="kp">
      <div className="kp-banner">
        <span className="kp-banner__mark"><KithMark size={300} /></span>
      </div>
      <div className="kp-head">
        <span className="kp-avatar"><Avatar name={name} photoId={m.self.photoId} tier="proximo" size={132} /></span>
        <div className="kp-actions">
          <Link href="/map" className="btn">Abrir no mapa</Link>
          <Link href="/chat" className="btn btn-primary">Perguntar à rede</Link>
        </div>
      </div>

      <div className="kp-id">
        <h1 className="text-[44px] font-semibold leading-none tracking-[-0.04em] text-ink">{name}</h1>
        {m.linkedin?.headline && <p className="mt-3 text-[18px] text-metal-700">{m.linkedin.headline}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-metal-600">
          {m.linkedin?.location && <span className="inline-flex items-center gap-1"><MapPin size={14} />{m.linkedin.location.replace(/, Brazil$/, '')}</span>}
          {current.map((p, i) => <span key={i}>· {p.title} na <b className="font-medium text-ink">{p.company}</b></span>)}
          {Object.entries(m.stats.sources).sort((a, b) => b[1] - a[1]).map(([s]) => <span key={s} className="kp-src"><img src={`/logos/${badgeFor(s).logo || `${s}.svg`}`} alt="" />{SOURCE_LABEL[s] ?? s}</span>)}
        </div>
      </div>

      <div className="kp-stats">
        <Stat n={m.stats.proximo} label="próximos" hint="vocês conversam" />
        <Stat n={m.stats.conhecido} label="conhecidos" hint="agenda, LinkedIn, grupos" />
        <Stat n={m.stats.companies} label="empresas" hint="com alguém que você conhece" />
        <Stat n={m.stats.circles} label="círculos" hint="grupos e empresas" />
        <div className="kp-sectors">
          <span className="label !text-[11px]">onde sua rede trabalha</span>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {m.sectors.map((s) => <span key={s.key} className="chip !py-0.5 !text-[12px]">{s.label} <span className="opacity-60">{s.n}</span></span>)}
          </div>
        </div>
      </div>

      <ProfileBody people={m.people} circles={m.circles} />
    </div>
  )
}

function Stat({ n, label, hint }: { n: number; label: string; hint: string }) {
  return (
    <div className="kp-stat" title={hint}>
      <span className="text-[28px] font-semibold tracking-[-0.03em] text-ink">{n.toLocaleString('pt-BR')}</span>
      <span className="label !text-[12px]">{label}</span>
    </div>
  )
}
