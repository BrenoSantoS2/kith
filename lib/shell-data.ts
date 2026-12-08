import type { Db } from './db'
import { tierOf } from './manual-map'
import { listPeople } from './manual-network'

export type ShellData = {
  counts: { proximo: number; conhecido: number; total: number }
  /** há senha configurada: mostra o botão de sair */
  canSignOut: boolean
}

/** O que a barra lateral mostra. */
export async function loadShellData(db: Db, canSignOut: boolean): Promise<ShellData> {
  const people = await listPeople(db)
  const count = (t: string) => people.filter((p) => tierOf(p.closeness) === t).length
  return { counts: { proximo: count('proximo'), conhecido: count('conhecido'), total: people.length }, canSignOut }
}
