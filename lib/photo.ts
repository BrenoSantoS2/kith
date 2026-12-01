import fs from 'node:fs'
import path from 'node:path'
import { DATA_DIR, type DB } from '../db'

/** Serve a foto salva no contato (extra_json.photo), só de dentro de data/photos. */
export function photoResponse(db: DB, contactId: number) {
  const extra = db.prepare(`SELECT extra_json FROM contact WHERE id = ?`).pluck().get(contactId) as string | undefined
  const file = extra && JSON.parse(extra).photo
  if (!file || !path.resolve(file).startsWith(path.join(DATA_DIR, 'photos') + path.sep) || !fs.existsSync(file)) return new Response(null, { status: 404 })
  return new Response(fs.readFileSync(file), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600' } })
}

/** Contato que tem a foto da pessoa (passando pelo contato principal, se o id for de um secundário). */
export function personPhotoId(db: DB, id: number) {
  return db.prepare(`
    SELECT p.photo_id FROM contact_stats s JOIN contact_stats p ON p.contact_id = COALESCE(s.person_id, s.contact_id)
    WHERE s.contact_id = ?`).pluck().get(id) as number | null | undefined
}
