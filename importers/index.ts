import path from 'node:path'
import { DATA_DIR, refreshStats, type DB } from '../db'
import { importGoogle } from './google'
import { importGranola } from './granola'
import { importImessage } from './imessage'
import { importCalls } from './calls'
import { importTelegram } from './telegram'
import { importMessenger } from './messenger'
import { importMacMail } from './macmail'
import { importMacCalendar } from './maccal'
import { importMeetingSnapshot } from './shared/meetings'
import { importOutlook } from './outlook'
import { importInstagram } from './instagram'
import { importLinkedin } from './linkedin'
import { Store, type ImportOptions, type ImportResult } from './shared/store'
import { importVcard } from './vcard'
import { importWhatsapp } from './whatsapp'

export const IMPORTERS = {
  whatsapp: importWhatsapp,
  linkedin: importLinkedin,
  instagram: importInstagram,
  vcard: importVcard,
  google: importGoogle,
  granola: importGranola,
  imessage: importImessage,
  calls: importCalls,
  telegram: importTelegram,
  messenger: importMessenger,
  macmail: importMacMail,
  maccal: importMacCalendar,
  // Fireflies e Fathom: o app busca pela chave de API (lib/meetings) e importa o retrato como o Granola
  fireflies: importMeetingSnapshot,
  fathom: importMeetingSnapshot,
  outlook: importOutlook,
} as const

export type Source = keyof typeof IMPORTERS
export const SOURCES = Object.keys(IMPORTERS) as Source[]

/** Roda um importador isolado numa transação. Erro fatal faz rollback só dessa fonte. */
export function runImport(db: DB, source: Source, filePath: string, opts: ImportOptions = {}): ImportResult {
  const importer = IMPORTERS[source]
  if (!importer) throw new Error(`fonte desconhecida: ${source}. Use: ${SOURCES.join(', ')}`)
  const resolved = filePath ? path.resolve(filePath.replace(/^~(?=\/)/, process.env.HOME ?? '~')) : ''
  const store = new Store(db, source, resolved, opts.dataDir ?? DATA_DIR)
  let fatal: unknown
  try {
    db.transaction(() => importer(store, resolved, opts))()
  } catch (e) {
    fatal = e
  }
  const result = store.finish(fatal)
  refreshStats(db)
  return result
}
