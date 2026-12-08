import { redirect } from 'next/navigation'

export const dynamic = 'force-dynamic'

/** O mapa da rede virou o mapa único em /map. Links antigos (?person=ID) abrem a pessoa lá. */
export default async function NetworkMapRedirect({ searchParams }: { searchParams: Promise<{ person?: string | string[] }> }) {
  const { person } = await searchParams
  const id = typeof person === 'string' && /^\d+$/.test(person) ? person : null
  redirect(id ? `/map?focus=person:${id}` : '/map')
}
