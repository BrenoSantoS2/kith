import Link from 'next/link'
import { getDb } from '@/lib/db'
import type { MapSelection } from '@/lib/map-graph'
import { manualMapModel, manualProModel } from '@/lib/manual-map'
import { listPeople, listTags } from '@/lib/manual-network'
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

// Um mapa só: o mapa original, com as pessoas que você cadastrou em Minha rede.
export default async function MapPage({ searchParams }: { searchParams: Promise<{ focus?: string; view?: string; mode?: string }> }) {
  const { focus, view, mode } = await searchParams
  const db = getDb()
  const [people, tags] = await Promise.all([listPeople(db), listTags(db)])
  if (people.length === 0 && tags.circles.length + tags.sectors.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="max-w-sm space-y-3 text-center">
          <h1 className="text-lead">Seu mapa ainda está vazio</h1>
          <p className="text-[15px] text-metal-600">O mapa mostra só as pessoas que você cadastra. Comece por quem mais importa.</p>
          <Link href="/network" className="btn btn-primary">Cadastrar em Minha rede</Link>
        </div>
      </div>
    )
  }
  const model = manualMapModel(people, Date.now(), tags)
  const pro = manualProModel(people, tags)
  // sem nenhuma empresa nem setor nas fichas, o Profissional fica vazio: some
  const hasPro = pro.sectors.length > 0
  return (
    <div className="h-full">
      <MindMap model={model} pro={pro} people={people} tags={tags} hasPro={hasPro} initialFocus={parseFocus(focus)}
        initialView={view === 'lista' || view === 'mapa' ? view : undefined} initialMode={mode === 'pro' || mode === 'social' || mode === 'pessoas' ? mode : undefined} />
    </div>
  )
}
