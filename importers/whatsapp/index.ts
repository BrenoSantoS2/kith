import AdmZip from 'adm-zip'
import Database from 'better-sqlite3'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isDir } from '../shared/fs'
import { appleToIso, normalizeName } from '../shared/normalize'
import type { ImportOptions, Store } from '../shared/store'

export const DEFAULT_CHATSTORAGE = path.join(os.homedir(), 'Library/Group Containers/group.net.whatsapp.WhatsApp.shared/ChatStorage.sqlite')

/** Erro com código: a tela de Importar mostra o botão certo (abrir os Ajustes do Mac) em vez do texto técnico. */
const coded = (code: string, message: string) => Object.assign(new Error(message), { code })

/** O WhatsApp Desktop guarda as conversas numa pasta protegida do Mac: sem Acesso Total ao Disco, a leitura é negada. */
function checkDesktop(file: string) {
  try {
    fs.accessSync(file, fs.constants.R_OK)
    return
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code === 'EPERM' || code === 'EACCES') throw coded('needs_disk_access', 'O Mac não deixou o Kith ler as conversas do WhatsApp. Falta dar Acesso Total ao Disco pro Kith.')
  }
  const installed = ['/Applications/WhatsApp.app', path.join(os.homedir(), 'Applications/WhatsApp.app')].some((a) => fs.existsSync(a))
  if (!installed) throw coded('whatsapp_missing', 'Não achei o WhatsApp Desktop neste Mac. Instale, entre com o QR code do celular e tente de novo.')
  // instalado mas sem as conversas: ainda não entrou/sincronizou, ou o Mac está escondendo a pasta (sem permissão)
  throw coded('needs_disk_access', 'Não achei as conversas do WhatsApp Desktop. Abra o WhatsApp e espere sincronizar; se já fez isso, falta dar Acesso Total ao Disco pro Kith.')
}

export function jidKind(jid: string | null | undefined): 'person' | 'lid' | 'group' | null {
  if (!jid) return null
  if (jid.endsWith('@s.whatsapp.net')) return 'person'
  if (jid.endsWith('@lid')) return 'lid'
  if (jid.endsWith('@g.us')) return 'group'
  return null // status@broadcast, @broadcast, etc.
}

/**
 * Fotos de perfil: o WhatsApp Desktop guarda miniaturas (96×96) em Media/Profile/<id>.thumb, e o
 * ZWAPROFILEPICTUREITEM liga cada arquivo ao JID. O app só baixa a foto quando o contato aparece na
 * tela, então a cada reimportação vêm mais. Copia pra data/photos (o original nunca é tocado).
 */
function importProfilePhotos(store: Store, src: Database.Database, tables: Map<string, Set<string>>, waDir: string, contactOf: (jid: string) => number | null) {
  const cols = tables.get('ZWAPROFILEPICTUREITEM')
  if (!cols?.has('ZJID') || !cols.has('ZPATH')) return
  const dir = path.join(store.dataDir, 'photos')
  fs.mkdirSync(dir, { recursive: true })
  const rows = src.prepare(`SELECT ZJID, ZPATH FROM ZWAPROFILEPICTUREITEM WHERE ZPATH IS NOT NULL AND ZJID IS NOT NULL`).all() as { ZJID: string; ZPATH: string }[]
  for (const r of rows) {
    const kind = jidKind(r.ZJID)
    if (kind !== 'person' && kind !== 'lid') continue
    const file = ['.thumb', '.jpg', ''].map((ext) => path.join(waDir, r.ZPATH + ext)).find((f) => fs.existsSync(f) && fs.statSync(f).isFile())
    if (!file) continue
    const id = contactOf(r.ZJID)
    if (!id) continue
    try {
      const dest = path.join(dir, `wa-${id}.jpg`)
      const data = fs.readFileSync(file)
      if (!fs.existsSync(dest) || fs.statSync(dest).size !== data.length) fs.writeFileSync(dest, data)
      store.db.prepare(`UPDATE contact SET extra_json = json_set(extra_json, '$.photo', ?) WHERE id = ?`).run(dest, id)
      store.inc('photos')
    } catch (e) {
      store.error(`foto de ${r.ZJID}: ${(e as Error).message}`)
    }
  }
}

/** O JID que está em ≥90% dos grupos (e em pelo menos 5) é o dono da conta. */
export function detectSelf(sessionsOf: Map<string, Set<number>>): string | null {
  const all = new Set<number>()
  for (const s of sessionsOf.values()) for (const id of s) all.add(id)
  if (all.size < 5) return null
  const ranked = [...sessionsOf.entries()].map(([jid, s]) => [jid, s.size] as const).sort((a, b) => b[1] - a[1])
  const [top, second] = ranked
  if (!top || top[1] < all.size * 0.9) return null
  if (second && second[1] >= all.size * 0.9) return null // ambíguo: melhor não chutar
  return top[0]
}

export function importWhatsapp(store: Store, p: string, opts: ImportOptions = {}) {
  const target = p || DEFAULT_CHATSTORAGE
  if (!p) checkDesktop(target)
  if (isDir(target)) {
    const cs = path.join(target, 'ChatStorage.sqlite')
    if (fs.existsSync(cs)) return importChatStorage(store, cs)
    const txts = fs.readdirSync(target).filter((f) => /\.(zip|txt)$/i.test(f))
    if (!txts.length) throw new Error(`nada importável em ${target}`)
    for (const f of txts) importExport(store, path.join(target, f), opts)
    return
  }
  if (!fs.existsSync(target)) {
    const hint = p ? '' : ' O WhatsApp Desktop precisa estar instalado, e o Kith (ou o terminal, se você roda pelo código) precisa de Acesso Total ao Disco em Ajustes › Privacidade e Segurança.'
    throw new Error(`arquivo não encontrado: ${target}.${hint}`)
  }
  if (/\.(zip|txt)$/i.test(target)) return importExport(store, target, opts)
  return importChatStorage(store, target)
}

// ---------- ChatStorage.sqlite (WhatsApp Desktop Mac) ----------

type BookEntry = { name: string | null; phone: string | null; wid: string | null; lid: string | null }
/** Agenda do WhatsApp (ContactsV2.sqlite, irmão do ChatStorage): liga @lid -> nome + telefone. */
export type AddressBook = { byLid: Map<string, BookEntry>; byWid: Map<string, BookEntry> }

function copyDb(file: string, dir: string): string | null {
  if (!fs.existsSync(file)) return null
  const copy = path.join(dir, path.basename(file))
  for (const suf of ['', '-wal', '-shm']) if (fs.existsSync(file + suf)) fs.copyFileSync(file + suf, copy + suf)
  return copy
}

function readAddressBook(store: Store, file: string | null): AddressBook {
  const book: AddressBook = { byLid: new Map(), byWid: new Map() }
  if (!file) return book
  let db: Database.Database | null = null
  try {
    db = new Database(file, { readonly: true, fileMustExist: true })
    const cols = new Set((db.prepare(`PRAGMA table_info(ZWAADDRESSBOOKCONTACT)`).all() as { name: string }[]).map((c) => c.name))
    if (!cols.has('ZLID') && !cols.has('ZWHATSAPPID')) return book
    const sel = (c: string) => (cols.has(c) ? c : `NULL AS ${c}`)
    for (const r of db.prepare(`SELECT ${sel('ZLID')}, ${sel('ZWHATSAPPID')}, ${sel('ZFULLNAME')}, ${sel('ZPHONENUMBER')} FROM ZWAADDRESSBOOKCONTACT`).all() as
      { ZLID: string | null; ZWHATSAPPID: string | null; ZFULLNAME: string | null; ZPHONENUMBER: string | null }[]) {
      const e: BookEntry = { name: normalizeName(r.ZFULLNAME), phone: r.ZPHONENUMBER, wid: jidKind(r.ZWHATSAPPID) === 'person' ? r.ZWHATSAPPID : null, lid: jidKind(r.ZLID) === 'lid' ? r.ZLID : null }
      if (e.lid) book.byLid.set(e.lid, e)
      if (e.wid) book.byWid.set(e.wid, e)
    }
    store.stats.address_book = book.byLid.size + [...book.byWid.values()].filter((e) => !e.lid).length
  } catch (e) {
    // agenda é bônus: se o formato mudar, o import segue sem ela
    store.error(`ContactsV2.sqlite ignorado: ${(e as Error).message}`)
  } finally {
    db?.close()
  }
  return book
}

function importChatStorage(store: Store, file: string) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kith-wa-'))
  try {
    const copy = copyDb(file, tmp)!
    const book = readAddressBook(store, copyDb(path.join(path.dirname(file), 'ContactsV2.sqlite'), tmp))
    const src = new Database(copy, { readonly: true, fileMustExist: true })
    try {
      readChatStorage(store, src, book, path.dirname(file))
    } finally {
      src.close()
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

function readChatStorage(store: Store, src: Database.Database, book: AddressBook, waDir: string) {
  const tables = new Map<string, Set<string>>()
  for (const { name } of src.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[]) {
    tables.set(name, new Set((src.prepare(`PRAGMA table_info("${name}")`).all() as { name: string }[]).map((c) => c.name)))
  }
  const need: Record<string, string[]> = { ZWACHATSESSION: ['Z_PK', 'ZCONTACTJID'], ZWAMESSAGE: ['Z_PK', 'ZCHATSESSION', 'ZISFROMME', 'ZMESSAGEDATE'] }
  for (const [t, cols] of Object.entries(need)) for (const c of cols) {
    if (!tables.get(t)?.has(c)) throw new Error(`schema inesperado: falta ${t}.${c}. Tabelas: ${[...tables.keys()].filter((n) => n.startsWith('ZWA')).join(', ')}`)
  }
  const sel = (t: string, c: string) => (tables.get(t)?.has(c) ? c : `NULL AS ${c}`)

  const pushNames = new Map<string, string>()
  if (tables.get('ZWAPROFILEPUSHNAME')?.has('ZJID')) {
    for (const r of src.prepare(`SELECT ZJID, ZPUSHNAME FROM ZWAPROFILEPUSHNAME`).all() as { ZJID: string; ZPUSHNAME: string }[]) if (r.ZPUSHNAME) pushNames.set(r.ZJID, r.ZPUSHNAME)
  }

  type Session = { Z_PK: number; ZCONTACTJID: string; ZPARTNERNAME: string | null }
  const sessions = src.prepare(`SELECT Z_PK, ZCONTACTJID, ${sel('ZWACHATSESSION', 'ZPARTNERNAME')} FROM ZWACHATSESSION`).all() as Session[]
  const savedName = new Map<string, string>()
  for (const s of sessions) if (jidKind(s.ZCONTACTJID) !== 'group' && s.ZPARTNERNAME) savedName.set(s.ZCONTACTJID, s.ZPARTNERNAME)

  // Mesma pessoa aparece como @lid (grupos) e como telefone (1:1). Com a agenda, o @lid vira o
  // JID de telefone: um contato só. Contatos @lid de imports antigos que agora têm telefone são
  // apagados antes (cascata leva interações/membros, que são recriados abaixo no JID canônico).
  const canonical = (jid: string) => (jidKind(jid) === 'lid' ? book.byLid.get(jid)?.wid ?? jid : jid)
  const stale = [...book.byLid.values()].filter((e) => e.wid).map((e) => e.lid!)
  const del = store.db.prepare(`DELETE FROM contact WHERE source = 'whatsapp' AND source_id = ?`)
  for (const lid of stale) del.run(lid)

  const contactIds = new Map<string, number>()
  const contactFor = (rawJid: string, fallbackName?: string | null) => {
    const jid = canonical(rawJid)
    if (contactIds.has(jid)) return contactIds.get(jid)!
    const kind = jidKind(jid)
    const entry = (kind === 'lid' ? book.byLid.get(jid) : book.byWid.get(jid)) ?? book.byLid.get(rawJid)
    const phone = kind === 'person' ? '+' + jid.split('@')[0].split(':')[0] : entry?.phone ?? null
    const saved = entry?.name ?? savedName.get(jid) ?? savedName.get(rawJid) ?? null
    const push = pushNames.get(jid) ?? pushNames.get(rawJid) ?? (entry?.lid ? pushNames.get(entry.lid) : undefined) ?? null
    const name = saved ?? normalizeName(fallbackName) ?? push ?? phone ?? jid
    const id = store.upsertContact({
      source_id: jid, display_name: name, phones: phone ? [phone] : [],
      extra: { jid_kind: kind, lid: entry?.lid ?? (jidKind(rawJid) === 'lid' ? rawJid : null), push_name: push, saved_name: saved },
    })
    if (entry && kind === 'person') store.inc('lid_resolved')
    contactIds.set(jid, id)
    return id
  }

  const bySession = new Map<number, { threadId: number; contactId: number | null; group: boolean }>()
  for (const s of sessions) {
    const kind = jidKind(s.ZCONTACTJID)
    if (!kind) { store.inc('skipped_sessions'); continue }
    if (kind === 'group') {
      bySession.set(s.Z_PK, { threadId: store.upsertThread({ source_thread_id: s.ZCONTACTJID, title: s.ZPARTNERNAME, is_group: true }), contactId: null, group: true })
      store.inc('groups')
    } else {
      const contactId = contactFor(s.ZCONTACTJID)
      const threadId = store.upsertThread({ source_thread_id: s.ZCONTACTJID, title: savedName.get(s.ZCONTACTJID) ?? s.ZPARTNERNAME, is_group: false })
      store.addMember(threadId, contactId)
      bySession.set(s.Z_PK, { threadId, contactId, group: false })
      store.inc('chats_1to1')
    }
  }

  const memberJid = new Map<number, string>()
  if (tables.get('ZWAGROUPMEMBER')?.has('ZMEMBERJID')) {
    const counts = new Map<number, number>()
    const rows = src.prepare(`SELECT Z_PK, ZCHATSESSION, ZMEMBERJID, ${sel('ZWAGROUPMEMBER', 'ZCONTACTNAME')}, ${sel('ZWAGROUPMEMBER', 'ZISACTIVE')} FROM ZWAGROUPMEMBER`).all() as
      { Z_PK: number; ZCHATSESSION: number; ZMEMBERJID: string; ZCONTACTNAME: string | null; ZISACTIVE: number | null }[]
    // quem saiu do grupo desde o último import vira ex-membro: zera e marca de novo os atuais
    store.db.prepare(`UPDATE thread_member SET active = 0 WHERE thread_id IN (SELECT id FROM thread WHERE source = 'whatsapp' AND is_group = 1)`).run()

    // O dono da conta aparece como membro de todos os grupos: não é um contato, é você.
    const sessionsOf = new Map<string, Set<number>>()
    for (const m of rows) {
      if (!m.ZMEMBERJID || !bySession.get(m.ZCHATSESSION)?.group) continue
      const jid = canonical(m.ZMEMBERJID)
      if (!sessionsOf.has(jid)) sessionsOf.set(jid, new Set())
      sessionsOf.get(jid)!.add(m.ZCHATSESSION)
    }
    const selfJid = detectSelf(sessionsOf)
    let selfId: number | null = null
    if (selfJid) {
      selfId = contactFor(selfJid)
      store.upsertContact({ source_id: selfJid, extra: { is_self: true } })
      store.db.prepare(`DELETE FROM thread_member WHERE contact_id = ?`).run(selfId) // de imports antigos
      store.stats.self_detected = 1
    }

    for (const m of rows) {
      if (!m.ZMEMBERJID) continue
      memberJid.set(m.Z_PK, m.ZMEMBERJID)
      const s = bySession.get(m.ZCHATSESSION)
      if (!s?.group || !jidKind(m.ZMEMBERJID)) continue
      const active = m.ZISACTIVE !== 0 // ZISACTIVE = 0: saiu do grupo
      if (active) counts.set(s.threadId, (counts.get(s.threadId) ?? 0) + 1) // tamanho do grupo inclui você, como no app
      if (selfJid && canonical(m.ZMEMBERJID) === selfJid) continue
      store.addMember(s.threadId, contactFor(m.ZMEMBERJID, m.ZCONTACTNAME), active)
      store.inc(active ? 'group_memberships' : 'former_memberships')
    }
    for (const [t, n] of counts) store.setMemberCount(t, n)
  }

  importProfilePhotos(store, src, tables, waDir, (jid) => contactIds.get(canonical(jid)) ?? null)

  const msgs = src.prepare(`SELECT Z_PK, ZCHATSESSION, ZISFROMME, ZMESSAGEDATE, ${sel('ZWAMESSAGE', 'ZFROMJID')}, ${sel('ZWAMESSAGE', 'ZGROUPMEMBER')}, ${sel('ZWAMESSAGE', 'ZMESSAGETYPE')}, ${sel('ZWAMESSAGE', 'ZTEXT')}, ${sel('ZWAMESSAGE', 'ZSTANZAID')} FROM ZWAMESSAGE ORDER BY Z_PK`)
  // O WhatsApp às vezes guarda a mesma mensagem duas vezes (mesmo stanza id na mesma conversa).
  // Fica a primeira; a cópia sai do banco se veio de um import antigo.
  const seen = new Set<string>()
  const dropDup = store.db.prepare(`DELETE FROM interaction WHERE source = 'whatsapp' AND ext_id = ?`)
  for (const m of msgs.iterate() as Iterable<{ Z_PK: number; ZCHATSESSION: number; ZISFROMME: number; ZMESSAGEDATE: number; ZFROMJID: string | null; ZGROUPMEMBER: number | null; ZMESSAGETYPE: number | null; ZTEXT: string | null; ZSTANZAID: string | null }>) {
    const s = bySession.get(m.ZCHATSESSION)
    if (!s) continue
    if (m.ZSTANZAID) {
      const k = `${m.ZCHATSESSION}|${m.ZSTANZAID}`
      if (seen.has(k)) { dropDup.run(`cs:${m.Z_PK}`); store.inc('skipped_duplicates'); continue }
      seen.add(k)
    }
    if (m.ZMESSAGETYPE === 6 || m.ZMESSAGETYPE === 10) { store.inc('skipped_system_messages'); continue } // 6 = evento de grupo, 10 = aviso de sistema
    const ts = appleToIso(m.ZMESSAGEDATE)
    if (!ts) { store.error(`mensagem ${m.Z_PK} sem data`); continue }
    const out = m.ZISFROMME === 1
    let contactId: number | null = s.contactId
    if (s.group) {
      contactId = null
      if (!out) {
        const jid = (m.ZGROUPMEMBER != null ? memberJid.get(m.ZGROUPMEMBER) : null) ?? m.ZFROMJID
        if (jid && jidKind(jid) && jidKind(jid) !== 'group') {
          contactId = contactFor(jid)
          store.addMember(s.threadId, contactId, false) // mandou mensagem: no mínimo ex-membro
        }
      }
    }
    store.addInteraction({ contact_id: contactId, thread_id: s.threadId, ext_id: `cs:${m.Z_PK}`, timestamp: ts, direction: out ? 'out' : 'in', body: m.ZTEXT })
    store.inc(s.group ? 'group_messages' : 'messages_1to1')
  }
}

// ---------- Fallback: "Exportar conversa" (.zip / _chat.txt) ----------

const LINE_RES = [
  /^‎?\[(\d{1,2})\/(\d{1,2})\/(\d{2,4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp]\.?[Mm]\.?)?\] ([^:]+): /, // iOS
  /^‎?(\d{1,2})\/(\d{1,2})\/(\d{2,4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp]\.?[Mm]\.?)? - ([^:]+): /, // Android
]

export function parseChatLine(line: string, dateFormat: 'dmy' | 'mdy' = 'dmy'): { date: Date; sender: string } | null {
  for (const re of LINE_RES) {
    const m = line.match(re)
    if (!m) continue
    let [a, b, y, h] = [+m[1], +m[2], +m[3], +m[4]]
    const [d, mo] = dateFormat === 'dmy' ? [a, b] : [b, a]
    if (y < 100) y += 2000
    const ampm = m[7]?.toLowerCase()[0]
    if (ampm === 'p' && h < 12) h += 12
    if (ampm === 'a' && h === 12) h = 0
    return { date: new Date(y, mo - 1, d, h, +m[5], +(m[6] ?? 0)), sender: m[8].replace(/[‎‪‬]/g, '').trim() }
  }
  return null
}

function importExport(store: Store, file: string, opts: ImportOptions) {
  const texts: { key: string; text: string }[] = []
  const base = path.basename(file).replace(/\.(zip|txt)$/i, '')
  if (/\.zip$/i.test(file)) {
    for (const e of new AdmZip(file).getEntries()) if (/\.txt$/i.test(e.entryName)) texts.push({ key: `${base}/${e.entryName}`, text: e.getData().toString('utf8') })
  } else texts.push({ key: base, text: fs.readFileSync(file, 'utf8') })

  for (const { key, text } of texts) {
    const msgs = text.split(/\r?\n/).map((l, i) => ({ i, p: parseChatLine(l, opts.dateFormat) })).filter((x) => x.p)
    const me = normalizeName(opts.me)
    const senders = new Set(msgs.map((m) => m.p!.sender).filter((s) => s !== me))
    const title = base.replace(/^(WhatsApp Chat( with| -)?|Conversa do WhatsApp com)\s*/i, '') || key
    const threadId = store.upsertThread({ source_thread_id: `txt:${key}`, title, is_group: senders.size > 1 })
    const ids = new Map<string, number>()
    for (const s of senders) {
      const digits = s.replace(/[^\d]/g, '')
      const isPhone = /^\+?[\d\s()-]+$/.test(s) && digits.length >= 10
      const id = store.upsertContact(
        isPhone ? { source_id: `${digits}@s.whatsapp.net`, display_name: s, phones: ['+' + digits] } : { source_id: `name:${s}`, display_name: s },
        true,
      )
      ids.set(s, id)
      store.addMember(threadId, id)
    }
    const only = senders.size === 1 ? ids.get([...senders][0])! : null
    for (const { i, p } of msgs) {
      const out = !!me && p!.sender === me
      store.addInteraction({
        contact_id: out ? only : ids.get(p!.sender) ?? null, thread_id: threadId,
        ext_id: `txt:${key}:${i}`, timestamp: p!.date.toISOString(), direction: out ? 'out' : 'in',
      })
    }
    store.inc('txt_messages', msgs.length)
    if (!me) store.error(`${key}: sem --me, todas as mensagens ficaram como 'in'`)
  }
}
