import { redirect } from 'next/navigation'
import { getDb } from '@/db'

export const dynamic = 'force-dynamic'

/** A lista de pessoas virou a visão Lista do mapa. Na primeira vez (nada importado ainda), começa por Importar. */
export default function Home() {
  const empty = !getDb().prepare(`SELECT 1 FROM contact LIMIT 1`).get()
  redirect(empty ? '/import' : '/map')
}
