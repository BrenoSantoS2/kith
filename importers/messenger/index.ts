import fs from 'node:fs'
import path from 'node:path'
import { fixMojibake } from '../instagram'
import { isDir, walk } from '../shared/fs'
import { normalizeName, toIso } from '../shared/normalize'
import type { ImportOptions, Store } from '../shared/store'

// Messenger do Facebook. Dois formatos:
// - "Baixar suas informações" do Facebook (JSON): messages/inbox/<conversa>/message_N.json, com o mesmo formato das
//   DMs do Instagram (participants, messages[].sender_name, timestamp_ms, content), e a lista de amigos;
// - as conversas criptografadas, que o próprio Messenger exporta (Privacidade › Armazenamento seguro › Baixar):
//   um JSON por conversa com participants (nomes), threadName e messages[].senderName, timestamp, text.
// O export não traz id nem telefone: cada pessoa é o nome, e junta com as outras fontes pelo nome.

type Legacy = { participants?: { name: string }[]; messages?: { sender_name?: string; timestamp_ms?: number; content?: string; is_unsent?: boolean }[]; title?: string }
type Secure = { participants?: string[]; threadName?: string; messages?: { senderName?: string; timestamp?: number; text?: string; isUnsent?: boolean }[] }
type Thread = { key: string; title: string | null; participants: string[]; messages: { sender: string | null; ms: number; text: string | null }[] }

const fix = (s: string | null | undefined) => (s ? normalizeName(fixMojibake(s)) : null)

export function importMessenger(store: Store, root: string, opts: ImportOptions = {}) {
  const files = isDir(root) ? walk(root).filter((f) => f.endsWith('.json')) : [root]
  const threads = new Map<string, Thread>()
  let friends: { name: string; ts: number | null }[] = []
  let owner = normalizeName(opts.me)
  for (const f of files) {
    let json: unknown
    try { json = JSON.parse(fs.readFileSync(f, 'utf8')) } catch { continue }
    const base = path.basename(f)
    if (/^(your_)?friends(_v2)?\.json$/.test(base)) { friends = friendsOf(json); continue }
    if (/^profile_information\.json$/.test(base)) { owner ??= fix((json as { profile_v2?: { name?: { full_name?: string } } }).profile_v2?.name?.full_name); continue }
    const t = threadOf(json, f)
    if (!t) continue
    const prev = threads.get(t.key)
    if (prev) prev.messages.push(...t.messages) // message_1.json, message_2.json… da mesma conversa
    else threads.set(t.key, t)
  }
  if (!threads.size && !friends.length) throw new Error(`não achei conversas nem amigos do Facebook em ${root}. Use o export em JSON.`)

  // você: o nome do perfil, ou quem está em mais conversas
  if (!owner) {
    const count = new Map<string, number>()
    for (const t of threads.values()) for (const p of new Set(t.participants)) count.set(p, (count.get(p) ?? 0) + 1)
    owner = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  }
  const contactOf = (name: string) => store.upsertContact({ source_id: name, display_name: name }, true)

  for (const f of friends) {
    store.upsertContact({ source_id: f.name, display_name: f.name, extra: { facebook_friend: true, friends_since: f.ts ? toIso(f.ts * 1000) : null } }, true)
    store.inc('friends')
  }

  for (const t of threads.values()) {
    const others = [...new Set(t.participants.filter((p) => p !== owner))]
    if (!others.length) continue
    const group = others.length > 1
    const threadId = store.upsertThread({ source_thread_id: `fb:${t.key}`, title: t.title ?? (group ? null : others[0]), is_group: group, member_count: others.length + 1 })
    const ids = new Map(others.map((n) => [n, contactOf(n)]))
    for (const id of ids.values()) store.addMember(threadId, id)
    const partner = group ? null : ids.get(others[0])!
    t.messages.forEach((m, i) => {
      const ts = toIso(m.ms)
      if (!ts) return
      const out = !!owner && m.sender === owner
      const contactId = group ? (out ? null : (m.sender ? ids.get(m.sender) ?? contactOf(m.sender) : null)) : partner
      store.addInteraction({ contact_id: contactId, thread_id: threadId, ext_id: `fb:${t.key}:${m.ms}:${i}`, timestamp: ts, direction: out ? 'out' : 'in', body: m.text })
      store.inc(group ? 'group_messages' : 'messages_1to1')
    })
    store.inc(group ? 'groups' : 'chats_1to1')
  }
}

function threadOf(json: unknown, file: string): Thread | null {
  if (!json || typeof json !== 'object') return null
  const j = json as Legacy & Secure
  if (!Array.isArray(j.messages) || !Array.isArray(j.participants)) return null
  // pacote do Facebook: participants = [{ name }]; a pasta da conversa é a chave
  if (j.participants.length && typeof j.participants[0] === 'object') {
    const legacy = j as Legacy
    return {
      key: path.basename(path.dirname(file)), title: fix(legacy.title),
      participants: legacy.participants!.map((p) => fix(p.name)).filter((n): n is string => !!n),
      messages: legacy.messages!.filter((m) => !m.is_unsent && m.timestamp_ms).map((m) => ({ sender: fix(m.sender_name), ms: m.timestamp_ms!, text: m.content ? fixMojibake(m.content).trim() || null : null })),
    }
  }
  // conversas criptografadas: participants = ["Nome"]; o arquivo é a conversa
  const secure = j as Secure
  return {
    key: `e2ee:${path.basename(file, '.json')}`, title: fix(secure.threadName),
    participants: secure.participants!.map((p) => fix(p)).filter((n): n is string => !!n),
    messages: secure.messages!.filter((m) => !m.isUnsent && m.timestamp).map((m) => ({ sender: fix(m.senderName), ms: m.timestamp!, text: m.text?.trim() || null })),
  }
}

function friendsOf(json: unknown): { name: string; ts: number | null }[] {
  const list = (json as { friends_v2?: unknown; friends?: unknown })?.friends_v2 ?? (json as { friends?: unknown })?.friends
  if (!Array.isArray(list)) return []
  return list.map((f: { name?: string; timestamp?: number }) => ({ name: fix(f.name) ?? '', ts: f.timestamp ?? null })).filter((f) => f.name)
}
