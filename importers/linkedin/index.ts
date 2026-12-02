import fs from 'node:fs'
import Papa from 'papaparse'
import { findFile } from '../shared/fs'
import { toIso } from '../shared/normalize'
import type { ImportOptions, Store } from '../shared/store'
import { setSetting } from '../../lib/settings'

export function normalizeLinkedinUrl(u: unknown): string | null {
  if (!u) return null
  let s = String(u).trim()
  // Connections.csv manda "jo%c3%a3o-...", messages.csv manda "joão-...": decodifica antes de comparar
  try { s = decodeURIComponent(s) } catch { /* % solto: mantém como veio */ }
  s = s.normalize('NFC').toLowerCase()
  if (!s) return null
  s = s.split(/[?#]/)[0].replace(/\/+$/, '').replace(/^http:\/\//, 'https://').replace(/^https:\/\/(?:[a-z]{2}\.)?linkedin\.com/, 'https://www.linkedin.com')
  if (!s.startsWith('http')) s = 'https://' + s
  return s
}

type Row = Record<string, string>

/** O CSV do LinkedIn começa com notas; o cabeçalho é a primeira linha que começa com `headerStart`. */
export function readCsv(store: Store, file: string, headerStart?: string): Row[] {
  let text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '')
  let skipped = 0
  if (headerStart) {
    const lines = text.split(/\r?\n/)
    const idx = lines.findIndex((l) => l.replace(/^"/, '').startsWith(headerStart))
    if (idx < 0) throw new Error(`cabeçalho "${headerStart}" não encontrado em ${file}`)
    skipped = idx
    text = lines.slice(idx).join('\n')
  }
  const res = Papa.parse<Row>(text, { header: true, skipEmptyLines: true, transformHeader: (h) => h.trim() })
  for (const e of res.errors) store.error(`${file} linha ${(e.row ?? 0) + skipped + 2}: ${e.message}`)
  return res.data
}

const col = (r: Row, ...names: string[]) => {
  for (const n of names) {
    const k = Object.keys(r).find((k) => k.toLowerCase() === n.toLowerCase())
    if (k && r[k]?.trim()) return r[k].trim()
  }
  return null
}

const parseDate = (s: string | null) => (s ? toIso(/utc|z$|[+-]\d\d:?\d\d$/i.test(s) ? s : s + ' UTC') ?? toIso(s) : null)

export function importLinkedin(store: Store, p: string, opts: ImportOptions = {}) {
  const connFile = findFile(p, 'Connections.csv')
  const msgFile = findFile(p, 'messages.csv')
  if (!connFile && !msgFile) {
    // o LinkedIn manda o export em dois emails: o primeiro (Basic_LinkedInDataExport) chega rápido e só tem o perfil;
    // as conexões e as mensagens vêm no segundo, o completo, em até 24 horas
    if (findFile(p, 'Profile.csv') || findFile(p, 'Registration.csv')) {
      throw new Error('Esse é o primeiro arquivo do LinkedIn, que só traz o seu perfil. As conexões e as mensagens vêm no arquivo completo, que o LinkedIn manda num segundo email em até 24 horas (o nome começa com Complete_LinkedInDataExport). Quando chegar, solte esse aqui.')
    }
    throw new Error('Não achei a lista de conexões (Connections.csv) nem as mensagens nesse arquivo. Confira se é o .zip que o LinkedIn mandou por email.')
  }

  migrateEncodedUrls(store)
  importOwnProfile(store, p)

  if (connFile) {
    readCsv(store, connFile, 'First Name').forEach((r, i) => {
      const first = col(r, 'First Name')
      const last = col(r, 'Last Name')
      const url = normalizeLinkedinUrl(col(r, 'URL'))
      const name = [first, last].filter(Boolean).join(' ')
      if (!url && !name) return store.error(`Connections.csv linha de dado ${i + 1}: sem URL e sem nome`)
      store.upsertContact({
        source_id: url ?? `name:${name.toLowerCase()}`,
        display_name: name, first_name: first, last_name: last, profile_url: url,
        company: col(r, 'Company'), position: col(r, 'Position'),
        connected_on: parseDate(col(r, 'Connected On')),
        emails: [col(r, 'Email Address')],
      })
      store.inc('connections')
    })
  }

  if (msgFile) importMessages(store, msgFile, opts)
}

/** Imports antigos guardaram URL com %xx. Apaga esses registros (o import recria com a URL decodificada)
 *  e traduz as decisões "mesma pessoa?" pra chave nova, pra nada que você decidiu se perder. */
function migrateEncodedUrls(store: Store) {
  const db = store.db
  const old = db.prepare(`SELECT id, source_id FROM contact WHERE source = 'linkedin' AND instr(source_id, '%') > 0`).all() as { id: number; source_id: string }[]
  if (!old.length) return
  const fix = (k: string) => (k.startsWith('linkedin:') ? `linkedin:${normalizeLinkedinUrl(k.slice('linkedin:'.length))}` : k)
  const decisions = db.prepare(`SELECT a_key, b_key, decision, decided_at FROM match_decision WHERE a_key LIKE 'linkedin:%' OR b_key LIKE 'linkedin:%'`).all() as { a_key: string; b_key: string; decision: string; decided_at: string }[]
  for (const d of decisions) {
    const [a, b] = [fix(d.a_key), fix(d.b_key)].sort()
    if (a === d.a_key && b === d.b_key) continue
    db.prepare(`DELETE FROM match_decision WHERE a_key = ? AND b_key = ?`).run(d.a_key, d.b_key)
    db.prepare(`INSERT OR REPLACE INTO match_decision(a_key, b_key, decision, decided_at) VALUES (?, ?, ?, ?)`).run(a, b, d.decision, d.decided_at)
  }
  const del = db.prepare(`DELETE FROM contact WHERE id = ?`)
  for (const o of old) del.run(o.id)
  store.stats.migrated_urls = old.length
}

function importMessages(store: Store, file: string, opts: ImportOptions) {
  const rows = readCsv(store, file, 'CONVERSATION ID')
  const parsed = rows.map((r) => {
    const urls = (col(r, 'RECIPIENT PROFILE URLS') ?? '').split(/[,\s]+/).map(normalizeLinkedinUrl).filter((x): x is string => !!x)
    const names = (col(r, 'TO') ?? '').split(',').map((s) => s.trim())
    return {
      conv: col(r, 'CONVERSATION ID'), title: col(r, 'CONVERSATION TITLE'),
      from: col(r, 'FROM'), fromUrl: normalizeLinkedinUrl(col(r, 'SENDER PROFILE URL')),
      to: urls.map((u, i) => ({ url: u, name: urls.length === names.length ? names[i] : null })),
      date: parseDate(col(r, 'DATE')),
    }
  })

  // Dono da conta: --me, ou a URL que aparece no maior número de conversas.
  let me = normalizeLinkedinUrl(opts.me)
  if (!me) {
    const convsByUrl = new Map<string, Set<string>>()
    for (const m of parsed) for (const u of [m.fromUrl, ...m.to.map((t) => t.url)]) if (u && m.conv) {
      if (!convsByUrl.has(u)) convsByUrl.set(u, new Set())
      convsByUrl.get(u)!.add(m.conv)
    }
    me = [...convsByUrl.entries()].sort((a, b) => b[1].size - a[1].size)[0]?.[0] ?? null
  }
  store.stats.me_detected = me ? 1 : 0

  // Quem mudou o slug do perfil aparece na mensagem com URL diferente da conexão: se o nome bate com
  // exatamente uma conexão, é ela.
  const connections = store.db.prepare(`SELECT source_id, display_name FROM contact WHERE source = 'linkedin' AND connected_on IS NOT NULL`).all() as { source_id: string; display_name: string | null }[]
  const connUrls = new Set(connections.map((c) => c.source_id))
  const byName = new Map<string, string[]>()
  for (const c of connections) {
    const k = (c.display_name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
    if (k) byName.set(k, [...(byName.get(k) ?? []), c.source_id])
  }
  const resolve = (url: string, name: string | null) => {
    if (connUrls.has(url) || !name) return url
    const hits = byName.get(name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim())
    if (hits?.length === 1) { store.inc('aliased_by_name'); return hits[0] }
    return url
  }
  const person = (url: string, name: string | null) => {
    const u = resolve(url, name)
    return store.upsertContact({ source_id: u, profile_url: u, display_name: name }, true)
  }

  parsed.forEach((m, i) => {
    if (!m.conv || !m.date) return store.error(`messages.csv linha de dado ${i + 1}: sem CONVERSATION ID ou DATE`)
    const others = [m.fromUrl ? { url: m.fromUrl, name: m.from } : null, ...m.to].filter((x): x is { url: string; name: string | null } => !!x && x.url !== me)
    const threadId = store.upsertThread({ source_thread_id: m.conv, title: m.title, is_group: new Set(others.map((o) => o.url)).size > 1 })
    for (const o of others) store.addMember(threadId, person(o.url, o.name))
    const out = !!me && m.fromUrl === me
    const targets = out ? m.to.filter((t) => t.url !== me) : m.fromUrl ? [{ url: m.fromUrl, name: m.from }] : []
    if (!targets.length) store.addInteraction({ contact_id: null, thread_id: threadId, ext_id: `${m.conv}|${m.date}|${m.fromUrl}`, timestamp: m.date, direction: out ? 'out' : 'in' })
    for (const t of targets) {
      store.addInteraction({ contact_id: person(t.url, t.name), thread_id: threadId, ext_id: `${m.conv}|${m.date}|${m.fromUrl}|${t.url}`, timestamp: m.date, direction: out ? 'out' : 'in' })
    }
    store.inc('messages')
  })
}

/** Seu próprio perfil (Profile.csv + Positions.csv): vai pra página de perfil do Kith. */
export function importOwnProfile(store: Store, p: string) {
  const profFile = findFile(p, 'Profile.csv')
  if (!profFile) return
  const r = readCsv(store, profFile, 'First Name')[0]
  if (!r) return
  const posFile = findFile(p, 'Positions.csv')
  const positions = posFile ? readCsv(store, posFile, 'Company Name').map((x) => ({
    company: col(x, 'Company Name'), title: col(x, 'Title'), location: col(x, 'Location'), started: col(x, 'Started On'), finished: col(x, 'Finished On'),
  })).filter((x) => x.company) : []
  const geo = col(r, 'Geo Location')
  setSetting(store.db, 'linkedin_profile', JSON.stringify({
    name: [col(r, 'First Name'), col(r, 'Last Name')].filter(Boolean).join(' ') || null,
    headline: col(r, 'Headline'), summary: col(r, 'Summary'), industry: col(r, 'Industry'),
    // "01101-080, São Paulo, São Paulo, Brazil" -> "São Paulo, Brazil" (sem CEP)
    location: geo ? geo.split(',').map((s) => s.trim()).filter((s, i, a) => !/\d/.test(s) && a.indexOf(s) === i).join(', ') : null,
    websites: col(r, 'Websites'), positions,
  }))
  store.inc('own_profile')
}
