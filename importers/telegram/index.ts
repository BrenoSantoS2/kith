import fs from 'node:fs'
import path from 'node:path'
import { isDir, walk } from '../shared/fs'
import { normalizeName, toIso } from '../shared/normalize'
import type { ImportOptions, Store } from '../shared/store'

// Telegram: o result.json que o Telegram Desktop exporta (Ajustes › Avançado › Exportar dados do Telegram, em JSON;
// ou "Exportar conversa" numa conversa só). Cada pessoa é o id do Telegram ("user123"); o telefone vem da lista de
// contatos do export e junta com o WhatsApp e a agenda.

type Text = string | ({ type?: string; text?: string } | string)[]
type Message = { id: number; type?: string; date?: string; date_unixtime?: string; from?: string | null; from_id?: string; actor_id?: string; text?: Text }
type Chat = { id: number; name?: string | null; type?: string; messages?: Message[] }
type Export = {
  personal_information?: { user_id?: number; first_name?: string; last_name?: string; phone_number?: string }
  contacts?: { list?: { user_id?: number; first_name?: string; last_name?: string; phone_number?: string }[] }
  chats?: { list?: Chat[] }
} & Partial<Chat>

/** Conversas que são de gente: privadas e grupos. Canais, bots e as mensagens salvas ficam de fora. */
const PERSONAL = new Set(['personal_chat'])
const GROUPS = new Set(['private_group', 'private_supergroup', 'public_supergroup'])

/** O texto do Telegram vem como string ou como lista de pedaços (links, negrito…): junta tudo. */
export const flatText = (t: Text | undefined): string | null => {
  if (!t) return null
  const s = typeof t === 'string' ? t : t.map((p) => (typeof p === 'string' ? p : p.text ?? '')).join('')
  return s.trim() || null
}

export function importTelegram(store: Store, p: string, _opts: ImportOptions = {}) {
  const files = isDir(p) ? walk(p).filter((f) => path.basename(f) === 'result.json') : [p]
  if (!files.length || !fs.existsSync(files[0])) throw new Error(`não achei o result.json do Telegram em ${p}. Exporte em JSON pelo Telegram Desktop.`)
  for (const f of files) {
    let data: Export
    try { data = JSON.parse(fs.readFileSync(f, 'utf8')) as Export } catch { throw new Error(`${path.basename(f)} não é um export do Telegram em JSON`) }
    readExport(store, data)
  }
}

function readExport(store: Store, data: Export) {
  // export da conta inteira (chats.list) ou de uma conversa só (o próprio arquivo é a conversa)
  const chats: Chat[] = data.chats?.list ?? (Array.isArray(data.messages) ? [data as Chat] : [])
  if (!chats.length && !data.contacts?.list?.length) throw new Error('esse result.json não tem conversas nem contatos: exporte em JSON pelo Telegram Desktop')
  const me = data.personal_information?.user_id ? `user${data.personal_information.user_id}` : guessMe(chats)

  // contatos do Telegram: nome e telefone (o telefone é o que junta com as outras fontes)
  const phoneOf = new Map<string, string>()
  for (const c of data.contacts?.list ?? []) {
    if (!c.user_id) continue
    const id = `user${c.user_id}`
    const name = normalizeName([c.first_name, c.last_name].filter(Boolean).join(' '))
    if (c.phone_number) phoneOf.set(id, c.phone_number)
    store.upsertContact({ source_id: id, display_name: name, phones: c.phone_number ? [c.phone_number] : [] })
    store.inc('telegram_contacts')
  }
  const contact = (id: string, name: string | null | undefined) =>
    store.upsertContact({ source_id: id, display_name: normalizeName(name), phones: phoneOf.has(id) ? [phoneOf.get(id)!] : [] }, true)

  for (const chat of chats) {
    const personal = PERSONAL.has(chat.type ?? '')
    if (!personal && !GROUPS.has(chat.type ?? '')) { store.inc('skipped_chats'); continue }
    const msgs = (chat.messages ?? []).filter((m) => m.type === 'message' && m.from_id)
    // na conversa privada, o id da conversa é o id da outra pessoa
    const partner = personal ? `user${chat.id}` : null
    const threadId = store.upsertThread({ source_thread_id: `tg:${chat.id}`, title: normalizeName(chat.name), is_group: !personal })
    const members = new Set<string>()
    const partnerId = partner ? contact(partner, chat.name) : null
    if (partnerId) store.addMember(threadId, partnerId)
    for (const m of msgs) {
      const ts = m.date_unixtime ? toIso(Number(m.date_unixtime) * 1000) : toIso(m.date)
      if (!ts) continue
      const from = m.from_id!
      const out = me ? from === me : partner ? from !== partner : false
      let contactId = partnerId
      if (!personal) {
        contactId = out ? null : contact(from, m.from)
        if (contactId && !members.has(from)) { members.add(from); store.addMember(threadId, contactId) }
      }
      store.addInteraction({ contact_id: contactId, thread_id: threadId, ext_id: `tg:${chat.id}:${m.id}`, timestamp: ts, direction: out ? 'out' : 'in', body: flatText(m.text) })
      store.inc(personal ? 'messages_1to1' : 'group_messages')
    }
    if (!personal) store.setMemberCount(threadId, members.size + 1)
    store.inc(personal ? 'chats_1to1' : 'groups')
  }
}

/** Sem os dados pessoais no export: você é quem escreve em mais conversas diferentes. */
function guessMe(chats: Chat[]): string | null {
  const seen = new Map<string, number>()
  for (const c of chats) for (const from of new Set((c.messages ?? []).map((m) => m.from_id).filter((x): x is string => !!x))) seen.set(from, (seen.get(from) ?? 0) + 1)
  const [top, second] = [...seen.entries()].sort((a, b) => b[1] - a[1])
  return top && top[1] > 1 && (!second || top[1] > second[1]) ? top[0] : null
}
