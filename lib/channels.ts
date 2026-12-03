import type { DB } from '../db'

// Todas as conexões que você tem com uma pessoa (unificada), canal por canal, com o link pra
// abrir a pessoa naquela plataforma. Só metadados: contagens, datas, cargo; nunca conteúdo.

export type ChannelKind = 'whatsapp' | 'imessage' | 'telegram' | 'messenger' | 'calls' | 'linkedin' | 'instagram' | 'gmail' | 'macmail' | 'calendar' | 'maccal' | 'granola' | 'fireflies' | 'fathom' | 'outlook' | 'contacts'

export type Channel = {
  kind: ChannelKind
  label: string
  logo: string
  /** linha principal ("3.210 mensagens · 14 grupos em comum") */
  summary: string
  /** detalhes curtos (cargo, desde quando, @) */
  details: string[]
  last: string | null
  /** quanto pesa: ordena os cards */
  weight: number
  link: { href: string; label: string } | null
  /** registro de origem, pra abrir os dados crus */
  contactId: number
}

const MEETING_TOOLS: Record<'granola' | 'fireflies' | 'fathom', { label: string; logo: string }> = {
  granola: { label: 'Granola', logo: 'granola.png' }, fireflies: { label: 'Fireflies', logo: 'fireflies.svg' }, fathom: { label: 'Fathom', logo: 'fathom.svg' },
}
const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : null)
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

type Member = {
  id: number; source: string; source_id: string; display_name: string | null; company: string | null; position: string | null
  profile_url: string | null; handle: string | null; connected_on: string | null; extra_json: string
}
type Agg = { n: number; out: number; last: string | null }

export function loadChannels(db: DB, contactId: number): Channel[] {
  // aceita qualquer registro da pessoa: resolve pro principal
  const personId = (db.prepare(`SELECT COALESCE(person_id, contact_id) FROM contact_stats WHERE contact_id = ?`).pluck().get(contactId) as number | undefined) ?? contactId
  const members = db.prepare(`
    SELECT c.id, c.source, c.source_id, c.display_name, c.company, c.position, c.profile_url, c.handle, c.connected_on, c.extra_json
    FROM contact c JOIN contact_stats s ON s.contact_id = c.id WHERE COALESCE(s.person_id, c.id) = ?`).all(personId) as Member[]
  if (!members.length) return []
  const ids = JSON.stringify(members.map((m) => m.id))
  const phones = db.prepare(`SELECT DISTINCT COALESCE(e164, raw) FROM contact_phone WHERE contact_id IN (SELECT value FROM json_each(?))`).pluck().all(ids) as string[]
  const emails = db.prepare(`SELECT DISTINCT email FROM contact_email WHERE contact_id IN (SELECT value FROM json_each(?))`).pluck().all(ids) as string[]
  const agg = (where: string, ...args: unknown[]): Agg =>
    db.prepare(`SELECT count(*) n, COALESCE(sum(direction = 'out'), 0) out, max(timestamp) last FROM interaction WHERE ${where}`).get(...args) as Agg
  const extra = (m: Member) => { try { return JSON.parse(m.extra_json || '{}') as Record<string, unknown> } catch { return {} } }
  const out: Channel[] = []

  for (const m of members) {
    const x = extra(m)
    if (m.source === 'whatsapp') {
      const a = agg(`contact_id = ?`, m.id)
      const direct = agg(`contact_id = ? AND thread_id IN (SELECT id FROM thread WHERE is_group = 0)`, m.id)
      const groups = db.prepare(`SELECT count(*) FROM thread_member tm JOIN thread t ON t.id = tm.thread_id AND t.is_group = 1 WHERE tm.contact_id = ? AND tm.active = 1`).pluck().get(m.id) as number
      const phone = m.source_id.endsWith('@s.whatsapp.net') ? m.source_id.split('@')[0] : phones[0]?.replace(/\D/g, '')
      out.push({
        kind: 'whatsapp', label: 'WhatsApp', logo: 'whatsapp.svg', contactId: m.id, last: a.last, weight: a.n * 1 + direct.out * 3 + groups,
        summary: [direct.n ? plural(direct.n, 'mensagem direta', 'mensagens diretas') : null, groups ? plural(groups, 'grupo em comum', 'grupos em comum') : null].filter(Boolean).join(' · ') || 'na sua rede do WhatsApp',
        details: [
          typeof x.saved_name === 'string' ? `salvo como “${x.saved_name}”` : typeof x.push_name === 'string' ? `perfil “${x.push_name}”` : null,
          a.last ? `última ${fmtDate(a.last)}` : null,
        ].filter(Boolean) as string[],
        link: phone && phone.length >= 10 ? { href: `https://wa.me/${phone}`, label: 'abrir conversa' } : null,
      })
    } else if (m.source === 'linkedin') {
      const a = agg(`contact_id = ?`, m.id)
      out.push({
        kind: 'linkedin', label: 'LinkedIn', logo: 'linkedin.svg', contactId: m.id, last: a.last, weight: 5 + a.n * 2,
        summary: [m.connected_on ? `conexão desde ${fmtDate(m.connected_on)}` : 'conversou com você', a.n ? plural(a.n, 'mensagem', 'mensagens') : null].filter(Boolean).join(' · '),
        details: [[m.position, m.company].filter(Boolean).join(' · ') || null].filter(Boolean) as string[],
        link: m.profile_url ? { href: m.profile_url, label: 'abrir perfil' } : null,
      })
    } else if (m.source === 'instagram') {
      const a = agg(`contact_id = ?`, m.id)
      const follow = x.mutual ? 'vocês se seguem' : x.follows_me ? 'segue você' : x.i_follow ? 'você segue' : null
      out.push({
        kind: 'instagram', label: 'Instagram', logo: 'instagram.svg', contactId: m.id, last: a.last, weight: (x.mutual ? 4 : 1) + a.n * 2,
        summary: [m.handle ? `@${m.handle}` : m.display_name, follow].filter(Boolean).join(' · '),
        details: [a.n ? plural(a.n, 'mensagem no direct', 'mensagens no direct') : null].filter(Boolean) as string[],
        link: m.handle ? { href: `https://www.instagram.com/${m.handle}/`, label: 'abrir perfil' } : null,
      })
    } else if (m.source === 'google') {
      const mail = agg(`contact_id = ? AND ext_id LIKE 'mail:%'`, m.id)
      const cal = agg(`contact_id = ? AND ext_id LIKE 'cal:%'`, m.id)
      const q = encodeURIComponent(emails.join(' OR ') || m.source_id)
      if (mail.n) out.push({
        kind: 'gmail', label: 'Gmail', logo: 'gmail.svg', contactId: m.id, last: mail.last, weight: mail.n + mail.out * 2,
        summary: `${plural(mail.n, 'email', 'emails')}${mail.out ? ` · ${mail.out.toLocaleString('pt-BR')} seus` : ''}`,
        details: [mail.last ? `último ${fmtDate(mail.last)}` : null, emails[0] ?? null].filter(Boolean) as string[],
        link: { href: `https://mail.google.com/mail/#search/${q}`, label: 'abrir no Gmail' },
      })
      if (cal.n) out.push({
        kind: 'calendar', label: 'Google Agenda', logo: 'google-calendar.svg', contactId: m.id, last: cal.last, weight: cal.n * 6,
        summary: plural(cal.n, 'reunião', 'reuniões'),
        details: [cal.last ? `última ${fmtDate(cal.last)}` : null].filter(Boolean) as string[],
        link: { href: `https://calendar.google.com/calendar/r/search?q=${encodeURIComponent(emails[0] ?? m.source_id)}`, label: 'ver na agenda' },
      })
      if (x.origin === 'contacts') out.push(contactsCard(m, 'Contatos do Google', 'google.svg', phones, emails))
    } else if (m.source === 'telegram' || m.source === 'messenger') {
      const a = agg(`contact_id = ?`, m.id)
      const direct = agg(`contact_id = ? AND thread_id IN (SELECT id FROM thread WHERE is_group = 0)`, m.id)
      const groups = db.prepare(`SELECT count(*) FROM thread_member tm JOIN thread t ON t.id = tm.thread_id AND t.is_group = 1 WHERE tm.contact_id = ? AND tm.active = 1`).pluck().get(m.id) as number
      const tg = m.source === 'telegram'
      if (a.n || groups || x.facebook_friend) out.push({
        kind: m.source, label: tg ? 'Telegram' : 'Messenger', logo: tg ? 'telegram.svg' : 'messenger.svg', contactId: m.id, last: a.last,
        weight: a.n + direct.out * 3 + groups + (x.facebook_friend ? 2 : 0),
        summary: [direct.n ? plural(direct.n, 'mensagem direta', 'mensagens diretas') : null, groups ? plural(groups, 'grupo em comum', 'grupos em comum') : null].filter(Boolean).join(' · ') || (x.facebook_friend ? 'amigos no Facebook' : `no seu ${tg ? 'Telegram' : 'Messenger'}`),
        details: [a.last ? `última ${fmtDate(a.last)}` : null].filter(Boolean) as string[],
        link: tg && /^user\d+$/.test(m.source_id) ? { href: `tg://user?id=${m.source_id.slice(4)}`, label: 'abrir no Telegram' } : null,
      })
    } else if (m.source === 'outlook') {
      const mail = agg(`contact_id = ? AND ext_id LIKE 'mail:%'`, m.id)
      const cal = agg(`contact_id = ? AND ext_id LIKE 'cal:%'`, m.id)
      if (mail.n || cal.n) out.push({
        kind: 'outlook', label: 'Outlook', logo: 'outlook.svg', contactId: m.id, last: [mail.last, cal.last].filter(Boolean).sort().pop() ?? null, weight: mail.n + mail.out * 2 + cal.n * 6,
        summary: [mail.n ? `${plural(mail.n, 'email', 'emails')}${mail.out ? ` (${mail.out.toLocaleString('pt-BR')} seus)` : ''}` : null, cal.n ? plural(cal.n, 'reunião', 'reuniões') : null].filter(Boolean).join(' · '),
        details: [cal.last ? `última reunião ${fmtDate(cal.last)}` : null, mail.last ? `último email ${fmtDate(mail.last)}` : null, m.source_id].filter(Boolean) as string[],
        link: { href: `mailto:${m.source_id}`, label: 'mandar email' },
      })
    } else if (m.source === 'macmail') {
      const a = agg(`contact_id = ?`, m.id)
      if (a.n) out.push({
        kind: 'macmail', label: 'Mail', logo: 'mail.png', contactId: m.id, last: a.last, weight: a.n + a.out * 2,
        summary: `${plural(a.n, 'email', 'emails')}${a.out ? ` · ${a.out.toLocaleString('pt-BR')} seus` : ''}`,
        details: [a.last ? `último ${fmtDate(a.last)}` : null, m.source_id].filter(Boolean) as string[],
        link: { href: `mailto:${m.source_id}`, label: 'mandar email' },
      })
    } else if (m.source === 'maccal') {
      const a = agg(`contact_id = ?`, m.id)
      if (a.n) out.push({
        kind: 'maccal', label: 'Agenda do Mac', logo: 'calendar.png', contactId: m.id, last: a.last, weight: a.n * 6,
        summary: plural(a.n, 'reunião', 'reuniões'),
        details: [a.last ? `última ${fmtDate(a.last)}` : null].filter(Boolean) as string[],
        link: null,
      })
    } else if (m.source === 'granola' || m.source === 'fireflies' || m.source === 'fathom') {
      const a = agg(`contact_id = ?`, m.id)
      const lastMeeting = x.last_meeting as { title?: string | null; url?: string | null } | undefined
      const tool = MEETING_TOOLS[m.source]
      if (a.n) out.push({
        kind: m.source, label: tool.label, logo: tool.logo, contactId: m.id, last: a.last, weight: a.n * 6,
        summary: plural(a.n, 'reunião gravada', 'reuniões gravadas'),
        details: [a.last ? `última ${fmtDate(a.last)}` : null, lastMeeting?.title ? `“${lastMeeting.title}”` : null].filter(Boolean) as string[],
        link: lastMeeting?.url ? { href: lastMeeting.url, label: 'abrir a última nota' } : null,
      })
    } else if (m.source === 'vcard') {
      out.push(x.origin === 'instagram_sync' ? contactsCard(m, 'Agenda do celular (via Instagram)', 'contacts.svg', phones, emails) : contactsCard(m, 'Contatos do iPhone', 'apple.svg', phones, emails))
    }
  }
  out.push(...appleChannels(db, members, agg))
  return out.sort((a, b) => b.weight - a.weight)
}

/** iMessage e ligações: a pessoa pode ter vários registros (telefone e email da Apple); vira um card de cada. */
function appleChannels(db: DB, members: Member[], agg: (where: string, ...args: unknown[]) => Agg): Channel[] {
  const out: Channel[] = []
  const im = members.filter((m) => m.source === 'imessage')
  if (im.length) {
    const ids = JSON.stringify(im.map((m) => m.id))
    const inRecs = `contact_id IN (SELECT value FROM json_each(?))`
    const all = agg(inRecs, ids)
    const direct = agg(`${inRecs} AND thread_id IN (SELECT id FROM thread WHERE is_group = 0)`, ids)
    const groups = db.prepare(`SELECT count(DISTINCT tm.thread_id) FROM thread_member tm JOIN thread t ON t.id = tm.thread_id AND t.is_group = 1 WHERE tm.contact_id IN (SELECT value FROM json_each(?)) AND tm.active = 1`).pluck().get(ids) as number
    if (all.n || groups) out.push({
      kind: 'imessage', label: 'iMessage', logo: 'messages.png', contactId: im[0].id, last: all.last, weight: all.n + direct.out * 3 + groups,
      summary: [direct.n ? plural(direct.n, 'mensagem direta', 'mensagens diretas') : null, groups ? plural(groups, 'grupo em comum', 'grupos em comum') : null].filter(Boolean).join(' · ') || 'no seu iMessage',
      details: [all.last ? `última ${fmtDate(all.last)}` : null].filter(Boolean) as string[],
      link: { href: `sms:${im[0].source_id}`, label: 'abrir no Mensagens' },
    })
  }
  const calls = members.filter((m) => m.source === 'calls')
  if (calls.length) {
    const ids = JSON.stringify(calls.map((m) => m.id))
    const talked = agg(`contact_id IN (SELECT value FROM json_each(?)) AND ext_id LIKE 'call:%'`, ids)
    const missed = agg(`contact_id IN (SELECT value FROM json_each(?)) AND ext_id LIKE 'missed:%'`, ids)
    const phone = calls.find((m) => !m.source_id.includes('@'))?.source_id
    if (talked.n || missed.n) out.push({
      kind: 'calls', label: 'Ligações', logo: 'phone.png', contactId: calls[0].id, last: talked.last ?? missed.last, weight: talked.n * 6 + missed.n,
      summary: [talked.n ? plural(talked.n, 'ligação', 'ligações') : 'nenhuma ligação atendida', missed.n ? `${missed.n.toLocaleString('pt-BR')} sem resposta` : null].filter(Boolean).join(' · '),
      details: [talked.last ? `última ${fmtDate(talked.last)}` : null, talked.out ? `${talked.out.toLocaleString('pt-BR')} feitas por você` : null].filter(Boolean) as string[],
      link: phone ? { href: `tel:${phone}`, label: 'ligar' } : null,
    })
  }
  return out
}

function contactsCard(m: Member, label: string, logo: string, phones: string[], emails: string[]): Channel {
  return {
    kind: 'contacts', label, logo, contactId: m.id, last: null, weight: 3,
    summary: 'na sua agenda',
    details: [...phones.slice(0, 2), ...emails.slice(0, 1)],
    link: phones[0] ? { href: `tel:${phones[0].replace(/[^\d+]/g, '')}`, label: 'ligar' } : emails[0] ? { href: `mailto:${emails[0]}`, label: 'mandar email' } : null,
  }
}
