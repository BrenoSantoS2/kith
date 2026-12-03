import type Database from 'better-sqlite3'
import os from 'node:os'
import path from 'node:path'
import { normalizeName } from '../shared/normalize'
import { checkMacFile, handleOf, macTime, optional, requireColumns, schemaOf, withDbCopy } from '../shared/mac'
import type { ImportOptions, Store } from '../shared/store'

// Ligações: o histórico de chamadas que o Mac recebe do iPhone (telefone, FaceTime e apps como o WhatsApp que usam
// a tela de ligação do iPhone). Fica em ~/Library/Application Support/CallHistoryDB, com Acesso Total ao Disco.
// Ligação atendida conta como encontro (ext_id "call:"); a perdida ou não atendida, só como tentativa ("missed:").

export const DEFAULT_CALL_HISTORY = path.join(os.homedir(), 'Library/Application Support/CallHistoryDB/CallHistory.storedata')

export function importCalls(store: Store, p: string, _opts: ImportOptions = {}) {
  const file = p || DEFAULT_CALL_HISTORY
  checkMacFile(file, 'o histórico de ligações',
    'Não achei o histórico de ligações neste Mac. No iPhone, ligue Ajustes › Telefone › Ligações em Outros Dispositivos, com o mesmo Apple ID do Mac, e faça uma ligação pra ele aparecer.')
  withDbCopy(file, (db) => readCalls(store, db))
}

function readCalls(store: Store, src: Database.Database) {
  const t = schemaOf(src)
  requireColumns(t, { ZCALLRECORD: ['Z_PK', 'ZADDRESS', 'ZDATE'] }, 'histórico de ligações')
  const col = (c: string) => optional(t, 'ZCALLRECORD', c)
  const rows = src.prepare(`SELECT ZCALLRECORD.Z_PK, ZCALLRECORD.ZADDRESS, ZCALLRECORD.ZDATE, ${col('ZUNIQUE_ID')}, ${col('ZNAME')}, ${col('ZDURATION')}, ${col('ZORIGINATED')}, ${col('ZANSWERED')}, ${col('ZSERVICE_PROVIDER')} FROM ZCALLRECORD ORDER BY ZDATE`)
  for (const r of rows.iterate() as Iterable<{ Z_PK: number; ZADDRESS: unknown; ZDATE: number; ZUNIQUE_ID: string | null; ZNAME: string | null; ZDURATION: number | null; ZORIGINATED: number | null; ZANSWERED: number | null; ZSERVICE_PROVIDER: string | null }>) {
    const who = handleOf(r.ZADDRESS)
    if (!who) { store.inc('calls_unknown'); continue }
    const ts = macTime(r.ZDATE)
    if (!ts) continue
    // o nome é o que o iPhone mostrou na ligação (vem da sua agenda): nome de verdade vale, número não
    const name = normalizeName(r.ZNAME)
    const id = store.upsertContact({
      source_id: who.id, display_name: name && !/^[\d\s+().-]+$/.test(name) ? name : null,
      ...(who.kind === 'phone' ? { phones: [who.id] } : { emails: [who.id] }),
    }, true)
    const out = r.ZORIGINATED === 1
    const talked = r.ZANSWERED === 1 || (r.ZDURATION ?? 0) > 0
    store.addInteraction({ contact_id: id, thread_id: null, ext_id: `${talked ? 'call' : 'missed'}:${r.ZUNIQUE_ID ?? r.Z_PK}`, timestamp: ts, direction: out ? 'out' : 'in' })
    store.inc(talked ? 'calls' : 'missed_calls')
    if (talked && r.ZDURATION) store.inc('call_minutes', Math.round(r.ZDURATION / 60))
    if (/facetime/i.test(r.ZSERVICE_PROVIDER ?? '')) store.inc('facetime')
  }
}
