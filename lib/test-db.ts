import { PGlite } from '@electric-sql/pglite'
import { withSchema, type Db } from './db'

/** Postgres de verdade, em memória, para os testes (sem servidor nem rede). */
export async function testDb(): Promise<Db & { pg: PGlite }> {
  const pg = new PGlite()
  const db = withSchema({
    query: async <T,>(text: string, params?: unknown[]) => (await pg.query<T>(text, params as unknown[])).rows,
    exec: (text: string) => pg.exec(text),
  })
  return Object.assign(db, { pg })
}
