import fs from 'node:fs'
import path from 'node:path'
import { isDir, walk } from '../shared/fs'
import { fixMojibakeDeep, normalizeName, toIso } from '../shared/normalize'
import { Store, type ImportOptions } from '../shared/store'
import { dmFromHtml, relationsFromHtml, syncedContactsFromHtml } from './html'

type Rel = { username: string; href: string | null; ts: string | null }

const readJson = (f: string) => fixMojibakeDeep(JSON.parse(fs.readFileSync(f, 'utf8')))
const readHtml = (f: string) => fs.readFileSync(f, 'utf8')
/** JSON ou HTML (o Meta exporta nos dois formatos). */
const readRelations = (f: string) => (f.endsWith('.html') ? relationsFromHtml(readHtml(f)) : readJson(f))

export function extractRelations(json: unknown): Rel[] {
  const arr = Array.isArray(json) ? json : (Object.values((json ?? {}) as object).find(Array.isArray) ?? [])
  const out: Rel[] = []
  for (const item of arr as { title?: string; string_list_data?: { href?: string; value?: string; timestamp?: number }[] }[]) {
    const d = item?.string_list_data?.[0] ?? {}
    const fromHref = d.href?.match(/instagram\.com\/(?:_u\/)?([^/?#]+)/)?.[1]
    const username = (d.value || item?.title || fromHref || '').trim().toLowerCase()
    if (username) out.push({ username, href: d.href ?? null, ts: d.timestamp ? toIso(d.timestamp * 1000) : null })
  }
  return out
}

export function importInstagram(store: Store, root: string, opts: ImportOptions = {}) {
  if (!isDir(root)) throw new Error(`esperava a pasta extraída do export do Instagram: ${root}`)
  const files = walk(root)
  const followerFiles = files.filter((f) => /^followers(_\d+)?\.(json|html)$/.test(path.basename(f)))
  const followingFiles = files.filter((f) => /^following\.(json|html)$/.test(path.basename(f)))
  const dmFiles = files.filter((f) => /[\\/]inbox[\\/][^\\/]+[\\/]message_\d+\.(json|html)$/.test(f))
  const syncedFile = files.find((f) => /^synced_contacts\.(json|html)$/.test(path.basename(f)))
  if (!followerFiles.length && !followingFiles.length && !dmFiles.length && !syncedFile) throw new Error(`nenhum followers/following/inbox em ${root}`)

  const followers = new Map<string, Rel>()
  const following = new Map<string, Rel>()
  for (const f of followerFiles) for (const r of extractRelations(readRelations(f))) followers.set(r.username, r)
  for (const f of followingFiles) for (const r of extractRelations(readRelations(f))) following.set(r.username, r)

  for (const u of new Set([...followers.keys(), ...following.keys()])) {
    const fr = followers.get(u), fg = following.get(u)
    const extra: Record<string, unknown> = {}
    if (followerFiles.length) { extra.follows_me = !!fr; extra.followed_me_at = fr?.ts ?? null }
    if (followingFiles.length) { extra.i_follow = !!fg; extra.i_followed_at = fg?.ts ?? null }
    if (followerFiles.length && followingFiles.length) extra.mutual = !!fr && !!fg
    store.upsertContact({ source_id: u, handle: u, display_name: u, profile_url: fr?.href ?? fg?.href ?? `https://www.instagram.com/${u}`, extra }, false)
  }
  store.stats.followers = followers.size
  store.stats.following = following.size
  store.stats.mutual = [...followers.keys()].filter((u) => following.has(u)).length

  if (dmFiles.length) importDms(store, dmFiles, opts)
  if (syncedFile?.endsWith('.html')) importSyncedContacts(store, syncedFile)
}

/** Agenda do celular sincronizada com o Instagram: entra como contatos do celular (com telefone). */
function importSyncedContacts(store: Store, file: string) {
  const book = new Store(store.db, 'vcard', file, store.dataDir)
  let n = 0
  for (const c of syncedContactsFromHtml(readHtml(file))) {
    const key = c.phones[0]?.replace(/\D/g, '') || c.emails[0]?.toLowerCase() || c.name
    if (!key) continue
    book.upsertContact({ source_id: `ig-sync:${key}`, display_name: normalizeName(c.name) ?? undefined, phones: c.phones, emails: c.emails, extra: { origin: 'instagram_sync' } }, true)
    n++
  }
  book.finish()
  store.stats.synced_contacts = n
}

type DmFile = { participants?: { name: string }[]; messages?: { sender_name?: string; timestamp_ms?: number; content?: string }[]; title?: string }

/** O JSON do Instagram vem com UTF-8 lido como latin1 ("NÃ£o"): desfaz quando é o caso. */
export function fixMojibake(s: string): string {
  if (!/[\u00c2-\u00f4][\u0080-\u00bf]/.test(s)) return s
  const fixed = Buffer.from(s, 'latin1').toString('utf8')
  return fixed.includes('\ufffd') ? s : fixed
}

function importDms(store: Store, dmFiles: string[], opts: ImportOptions) {
  const threads = new Map<string, DmFile[]>()
  const html = new Map<string, ReturnType<typeof dmFromHtml>[]>()
  for (const f of dmFiles) {
    const dir = path.basename(path.dirname(f))
    if (f.endsWith('.html')) { html.set(dir, [...(html.get(dir) ?? []), dmFromHtml(readHtml(f))]); continue }
    if (!threads.has(dir)) threads.set(dir, [])
    threads.get(dir)!.push(readJson(f) as DmFile)
  }
  if (html.size) {
    // o HTML não lista participantes: você é quem manda mensagem em mais conversas;
    // conversa com no máximo 1 outro remetente é 1:1 e o título é o nome da outra pessoa
    const inThreads = new Map<string, number>()
    for (const parts of html.values()) for (const n of new Set(parts.flatMap((p) => p.messages.map((m) => m.sender_name)).filter(Boolean))) inThreads.set(n!, (inThreads.get(n!) ?? 0) + 1)
    const owner = opts.me ?? [...inThreads.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
    for (const [dir, parts] of html) {
      const senders = [...new Set(parts.flatMap((p) => p.messages.map((m) => m.sender_name)).filter((n): n is string => !!n))]
      const others = senders.filter((n) => n !== owner)
      const title = parts[0].title
      const listed = parts.find((p) => p.participants)?.participants
      const participants = listed ?? (others.length <= 1 && title ? [owner, title] : [owner, ...others])
      threads.set(dir, parts.map((p) => ({ title, participants: participants.filter((n): n is string => !!n).map((name) => ({ name })), messages: p.messages })))
    }
  }

  // Dono: --me, ou o participante presente em mais threads (o título da thread 1:1 é o nome do outro).
  let me = normalizeName(opts.me)
  if (!me) {
    const c = new Map<string, number>()
    for (const parts of threads.values()) for (const p of parts[0].participants ?? []) {
      const n = normalizeName(p.name)
      if (n && n !== normalizeName(parts[0].title)) c.set(n, (c.get(n) ?? 0) + 1)
    }
    me = [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  }

  // Liga pelo nome quando bate de forma única com display_name ou handle.
  const known = store.db.prepare(`SELECT id, display_name, handle FROM contact WHERE source = 'instagram' AND source_id NOT LIKE 'dm:%'`).all() as { id: number; display_name: string | null; handle: string | null }[]
  const byKey = new Map<string, number[]>()
  const handleToId = new Map<string, number>()
  for (const k of known) {
    for (const key of new Set([k.display_name?.toLowerCase(), k.handle?.toLowerCase()])) if (key) byKey.set(key, [...(byKey.get(key) ?? []), k.id])
    if (k.handle) { handleToId.set(k.handle.toLowerCase(), k.id); handleToId.set(k.handle.toLowerCase().replace(/[._]/g, ''), k.id) }
  }

  // @ cujas palavras estão todas no nome da DM ("fernando_lemos" ⊂ "Fernando Prado Lemos"), se for o único
  const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const handleWords = known.filter((k) => k.handle).map((k) => ({ id: k.id, words: fold(k.handle!).split(/[._\d]+/).filter((w) => w.length >= 2) })).filter((h) => h.words.length >= 2)
  const handleByName = (name: string): number | undefined => {
    const words = new Set(fold(name).split(/[^a-z]+/).filter(Boolean))
    const hits = handleWords.filter((h) => h.words.every((w) => words.has(w)))
    return hits.length === 1 ? hits[0].id : undefined
  }

  // Pré-passo: em DMs 1:1 a pasta é <username>_<id>; aprende nome -> contato pra usar também nos grupos.
  for (const [dir, parts] of threads) {
    const names = (parts[0].participants ?? []).map((p) => normalizeName(p.name)).filter((n) => n && n !== me)
    const id = handleToId.get(dir.replace(/_\d+$/, '').toLowerCase()) ?? (names.length === 1 ? handleByName(names[0]!) : undefined)
    if (id && names.length === 1) handleToId.set(dir.replace(/_\d+$/, '').toLowerCase(), id)
    if (names.length === 1 && id && !byKey.has(names[0]!.toLowerCase())) byKey.set(names[0]!.toLowerCase(), [id])
    // o @ que você segue ganha o nome que aparece na conversa ("manuelagcosta" -> "Manuela Costa")
    if (names.length === 1 && id) store.db.prepare(`UPDATE contact SET display_name = ? WHERE id = ? AND display_name = handle`).run(names[0], id)
  }

  for (const [dir, parts] of threads) {
    const participants = (parts[0].participants ?? []).map((p) => normalizeName(p.name)).filter((n): n is string => !!n)
    const others = participants.filter((n) => n !== me)
    const isGroup = participants.length > 2
    const threadId = store.upsertThread({ source_thread_id: `dm:${dir}`, title: parts[0].title ?? others.join(', '), is_group: isGroup, member_count: participants.length })
    const ids = new Map<string, number>()
    for (const name of others) {
      const hits = byKey.get(name.toLowerCase())
      // 1:1: a pasta costuma ser <username>_<id>
      const fromDir = !isGroup ? handleToId.get(dir.replace(/_\d+$/, '').toLowerCase()) : undefined
      const id = hits?.length === 1 ? hits[0] : fromDir ?? store.upsertContact({ source_id: `dm:${name}`, display_name: name }, true)
      if (hits?.length === 1 || fromDir) store.inc('dm_linked')
      ids.set(name, id)
      store.addMember(threadId, id)
    }
    const only = others.length === 1 ? ids.get(others[0])! : null
    parts.forEach((p, fi) => (p.messages ?? []).forEach((m, mi) => {
      const ts = toIso(m.timestamp_ms)
      if (!ts) return store.error(`DM ${dir}: mensagem sem timestamp`)
      const sender = normalizeName(m.sender_name)
      const out = !!me && sender === me
      store.addInteraction({ contact_id: out ? only : (sender ? ids.get(sender) ?? null : null), thread_id: threadId, ext_id: `dm:${dir}:${fi}:${mi}:${m.timestamp_ms}`, timestamp: ts, direction: out ? 'out' : 'in', body: m.content ? fixMojibake(m.content) : null })
      store.inc('dm_messages')
    }))
    store.inc('dm_threads')
  }
}
