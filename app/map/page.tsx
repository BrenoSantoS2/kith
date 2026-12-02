import { getDb } from '@/db'
import type { MapSelection } from '@/lib/map-graph'
import { loadMapModel } from '@/lib/map-model'
import { loadProModel } from '@/lib/pro-model'
import MindMap from './mind-map'

export const dynamic = 'force-dynamic'

function parseFocus(raw: string | undefined): MapSelection | null {
  if (!raw) return null
  const [kind, ...rest] = raw.split(':')
  const value = rest.join(':')
  if (kind === 'person' && /^\d+$/.test(value)) return { kind: 'person', id: Number(value) }
  if ((kind === 'circle' || kind === 'company' || kind === 'sector') && value) return { kind, key: value }
  return null
}

export default async function MapPage({ searchParams }: { searchParams: Promise<{ focus?: string; view?: string; mode?: string }> }) {
  const { focus, view, mode } = await searchParams
  const db = getDb()
  const model = loadMapModel(db)
  const pro = loadProModel(db)
  // sem nenhuma empresa (o LinkedIn sem empresa e cargo, desde dez/2026, ou sem LinkedIn), o Profissional fica vazio: some
  const hasPro = pro.totals.companies > 0
  return (
    <div className="h-full">
      <MindMap model={model} pro={pro} hasPro={hasPro} initialFocus={parseFocus(focus)}
        initialView={view === 'lista' || view === 'mapa' ? view : undefined} initialMode={mode === 'pro' || mode === 'social' || mode === 'pessoas' ? mode : undefined} />
    </div>
  )
}
