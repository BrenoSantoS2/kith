import fs from 'node:fs'
import { isAutomatedEmail, MAX_MEETING } from '../google'
import type { Meeting } from '../granola/parse'
import type { ImportOptions, Store } from './store'

// Ferramentas de notas de reunião (Granola, Fireflies, Fathom). O app busca as reuniões pela conta (lib/granola,
// lib/meetings) e salva um retrato em JSON; aqui cada participante vira contato (pelo email, que une com as outras
// fontes) e cada reunião vira uma interação com cada um ("meet:<reunião>:<email>"), que conta como encontro.
// O texto das notas não fica no banco: o resumo, o chat busca na hora.

export type MeetingSnapshot = { user_email: string | null; meetings: Meeting[] }

export function importMeetingSnapshot(store: Store, file: string, opts: ImportOptions = {}) {
  if (!fs.existsSync(file)) throw new Error(`arquivo não encontrado: ${file}`)
  const snap = JSON.parse(fs.readFileSync(file, 'utf8')) as MeetingSnapshot
  if (!Array.isArray(snap.meetings)) throw new Error('o retrato das reuniões veio vazio')
  const me = new Set([snap.user_email ?? '', ...(opts.me ?? '').split(/[,\s]+/)].map((s) => s.trim().toLowerCase()).filter((s) => s.includes('@')))

  // o nome de cada email: o primeiro que aparecer com nome (o mesmo convidado às vezes vem só com o email)
  const names = new Map<string, string>()
  for (const m of snap.meetings) for (const p of m.participants) if (p.name && !names.has(p.email)) names.set(p.email, p.name)

  // da mais antiga pra mais nova: a última reunião de cada pessoa é a que fica no contato
  const meetings = [...snap.meetings].sort((a, b) => a.at.localeCompare(b.at))
  for (const m of meetings) {
    const others = m.participants.filter((p) => !me.has(p.email) && !isAutomatedEmail(p.email))
    if (!others.length) { store.inc('meetings_without_people'); continue }
    if (Math.max(m.total ?? 0, m.participants.length) > MAX_MEETING) { store.inc('meetings_too_big'); continue }
    const last = { id: m.id, title: m.title, at: m.at, url: m.url }
    for (const p of others) {
      // nome de verdade sempre vale; o começo do email só entra se ainda não houver nome nenhum
      const id = store.upsertContact({
        source_id: p.email, display_name: names.get(p.email) ?? p.email.split('@')[0], emails: [p.email], extra: { origin: store.source, last_meeting: last },
      }, !names.has(p.email))
      store.addInteraction({ contact_id: id, thread_id: null, ext_id: `meet:${m.id}:${p.email}`, timestamp: m.at, direction: 'out' })
    }
    store.inc('meetings')
  }
}
