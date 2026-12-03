import type Database from 'better-sqlite3'
import os from 'node:os'
import path from 'node:path'
import { checkMacFile, coded, handleOf, macTime, optional, requireColumns, schemaOf, withDbCopy } from '../shared/mac'
import type { ImportOptions, Store } from '../shared/store'

// iMessage e SMS: as conversas do iPhone que o Mac guarda no app Mensagens (~/Library/Messages/chat.db).
// Funciona como o WhatsApp Desktop: lê na hora, com Acesso Total ao Disco. Cada handle (telefone ou email da
// Apple) vira contato, e o telefone junta com o WhatsApp e a agenda. Nomes não vêm daqui: vêm dessas fontes.

export const DEFAULT_CHAT_DB = path.join(os.homedir(), 'Library/Messages/chat.db')

/** Estilo da conversa no chat.db: 43 = grupo, 45 = privada. */
const GROUP_STYLE = 43

export function importImessage(store: Store, p: string, _opts: ImportOptions = {}) {
  const file = p || DEFAULT_CHAT_DB
  checkMacFile(file, 'as mensagens do iMessage',
    'Não achei as mensagens do iMessage neste Mac. Abra o app Mensagens e entre com o seu Apple ID; pra trazer as do iPhone, ligue Mensagens no iCloud (Mensagens › Ajustes › iMessage).')
  withDbCopy(file, (db) => readChatDb(store, db))
}

function readChatDb(store: Store, src: Database.Database) {
  const t = schemaOf(src)
  requireColumns(t, {
    handle: ['ROWID', 'id'], chat: ['ROWID', 'guid'], chat_handle_join: ['chat_id', 'handle_id'],
    chat_message_join: ['chat_id', 'message_id'], message: ['ROWID', 'guid', 'handle_id', 'date', 'is_from_me'],
  }, 'Mensagens')

  // contatos: um por telefone/email
  const contactOfHandle = new Map<number, number>()
  for (const h of src.prepare(`SELECT ROWID, id FROM handle`).all() as { ROWID: number; id: string }[]) {
    const who = handleOf(h.id)
    if (!who) continue
    const id = store.upsertContact({ source_id: who.id, ...(who.kind === 'phone' ? { phones: [who.id] } : { emails: [who.id] }) }, true)
    contactOfHandle.set(h.ROWID, id)
  }

  // conversas: privadas (com a pessoa) e grupos (com quem está nele)
  const membersOf = new Map<number, number[]>()
  for (const r of src.prepare(`SELECT chat_id, handle_id FROM chat_handle_join`).all() as { chat_id: number; handle_id: number }[]) {
    const c = contactOfHandle.get(r.handle_id)
    if (c) membersOf.set(r.chat_id, [...(membersOf.get(r.chat_id) ?? []), c])
  }
  const chats = new Map<number, { threadId: number; group: boolean; partner: number | null }>()
  for (const c of src.prepare(`SELECT chat.ROWID, chat.guid, ${optional(t, 'chat', 'style')}, ${optional(t, 'chat', 'display_name')} FROM chat`).all() as { ROWID: number; guid: string; style: number | null; display_name: string | null }[]) {
    const members = [...new Set(membersOf.get(c.ROWID) ?? [])]
    const group = c.style === GROUP_STYLE || members.length > 1
    if (!members.length) continue // conversa sem ninguém que dê pra identificar (código curto, serviço)
    const threadId = store.upsertThread({ source_thread_id: c.guid, title: group ? c.display_name?.trim() || null : null, is_group: group, member_count: members.length + 1 })
    for (const m of members) store.addMember(threadId, m)
    chats.set(c.ROWID, { threadId, group, partner: group ? null : members[0] })
    store.inc(group ? 'groups' : 'chats_1to1')
  }
  // Mensagens sem nenhuma conversa: o iMessage não está ligado neste Mac (é o caso mais comum)
  if (!chats.size) throw coded('source_empty', 'O app Mensagens deste Mac está vazio. Pra trazer as conversas do iPhone, entre com o seu Apple ID em Mensagens › Ajustes › iMessage, ligue "Ativar Mensagens no iCloud" e espere sincronizar.')

  const msgs = src.prepare(`
    SELECT message.ROWID, message.guid, ${optional(t, 'message', 'text')}, ${optional(t, 'message', 'attributedBody')}, message.handle_id, message.date, message.is_from_me,
      ${optional(t, 'message', 'associated_message_type')}, ${optional(t, 'message', 'item_type')}, chat_message_join.chat_id
    FROM message JOIN chat_message_join ON chat_message_join.message_id = message.ROWID ORDER BY message.ROWID`)
  for (const m of msgs.iterate() as Iterable<{ ROWID: number; guid: string; text: string | null; attributedBody: Buffer | null; handle_id: number; date: number; is_from_me: number; associated_message_type: number | null; item_type: number | null; chat_id: number }>) {
    const chat = chats.get(m.chat_id)
    if (!chat) continue
    // reações (curtir, amei…) e avisos de grupo (entrou, mudou o nome) não são mensagem
    if (m.associated_message_type) { store.inc('skipped_reactions'); continue }
    if (m.item_type) { store.inc('skipped_system_messages'); continue }
    const ts = macTime(m.date)
    if (!ts) continue
    const out = m.is_from_me === 1
    let contactId = chat.partner
    if (chat.group) {
      contactId = out ? null : contactOfHandle.get(m.handle_id) ?? null
      if (contactId) store.addMember(chat.threadId, contactId, false) // escreveu no grupo: no mínimo ex-membro
    }
    // anexo sem legenda vem como o caractere de objeto (￼): sem texto
    const body = (m.text ?? bodyFromAttributed(m.attributedBody))?.replace(/\uFFFC/g, '').trim() || null
    store.addInteraction({ contact_id: contactId, thread_id: chat.threadId, ext_id: `im:${m.guid}`, timestamp: ts, direction: out ? 'out' : 'in', body })
    store.inc(chat.group ? 'group_messages' : 'messages_1to1')
  }
}

/**
 * Nas versões novas do macOS o texto muitas vezes só existe no attributedBody (um NSAttributedString serializado
 * em "typedstream"). O texto vem logo depois da classe NSString: um "+", o tamanho e os bytes em UTF-8.
 */
export function bodyFromAttributed(buf: Buffer | null | undefined): string | null {
  if (!buf || !Buffer.isBuffer(buf)) return null
  const at = buf.indexOf('NSString')
  if (at < 0) return null
  const plus = buf.indexOf(0x2b, at + 8)
  if (plus < 0 || plus > at + 16) return null
  let p = plus + 1
  let len = buf[p]
  if (len === 0x81) { len = buf.readUInt16LE(p + 1); p += 3 }
  else if (len === 0x82) { len = buf.readUInt32LE(p + 1); p += 5 }
  else p += 1
  if (!len || p + len > buf.length) return null
  const text = buf.subarray(p, p + len).toString('utf8').trim()
  return text || null
}
