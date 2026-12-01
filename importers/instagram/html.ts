// Export do Instagram em HTML (a opção padrão do Meta). Converte pro mesmo formato do JSON.

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 }

export function decodeEntities(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;|&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .trim()
}

/** "Nov 14, 2026 1:56 pm" (o export diz que é UTC) -> ms. */
export function parseHtmlDate(s: string | null | undefined): number | null {
  const m = s?.trim().match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4})(?:,? (\d{1,2}):(\d{2})(?::(\d{2}))? ?([ap]m)?)?/i)
  if (!m) return null
  const mon = MONTHS[m[1].toLowerCase()]
  if (mon == null) return null
  let h = Number(m[4] ?? 0)
  const ap = m[7]?.toLowerCase()
  if (ap === 'pm' && h < 12) h += 12
  if (ap === 'am' && h === 12) h = 0
  return Date.UTC(Number(m[3]), mon, Number(m[2]), h, Number(m[5] ?? 0), Number(m[6] ?? 0))
}

/** Blocos de item do <main> (cada seguidor/mensagem/contato é um "pam ... uiBoxWhite"). */
function blocks(html: string): string[] {
  const main = html.slice(Math.max(0, html.indexOf('<main')))
  return main.split(/<div class="pam [^"]*uiBoxWhite[^"]*">/).slice(1)
}

/** followers_N.html / following.html -> mesmo formato que o JSON (string_list_data). */
export function relationsFromHtml(html: string) {
  return blocks(html).map((b) => {
    const h2 = b.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1]
    const a = b.match(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/)
    const href = a?.[1] ?? null
    const fromHref = href?.match(/instagram\.com\/(?:_u\/)?([^/?#"]+)/)?.[1] ?? null
    const value = decodeEntities(h2 ?? (a && !/^https?:/.test(a[2]) ? a[2] : fromHref ?? ''))
    const date = b.match(/<div>([A-Z][a-z]{2} \d{1,2}, \d{4}[^<]*)<\/div>/)?.[1]
    const ms = parseHtmlDate(date)
    return { title: value, string_list_data: [{ href: href ?? undefined, value, timestamp: ms ? Math.floor(ms / 1000) : undefined }] }
  }).filter((r) => r.title)
}

/** message_N.html -> { title, senders, messages } (participantes não vêm listados no HTML). */
export function dmFromHtml(html: string) {
  const title = decodeEntities(html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '') || undefined
  let participants: string[] | null = null
  const messages: { sender_name?: string; timestamp_ms?: number; content?: string }[] = []
  for (const b of blocks(html)) {
    const h2 = decodeEntities(b.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? '')
    const ts = parseHtmlDate(b.match(/class="_3-94 _a6-o">([\s\S]*?)<\/div>/)?.[1])
    // grupo: "Participants: A, B, C and D" (sem data); "Group Invite Link: On" também não é mensagem
    const parts = h2.match(/^Participants:\s*(.+)$/)
    if (parts) { participants = parts[1].split(/,\s*|\s+and\s+/).map((x) => x.trim()).filter(Boolean); continue }
    if (ts == null) continue
    // texto: o que está em _a6-p antes da data, sem tags (links e anexos viram o texto visível)
    const raw = b.match(/<div class="_3-95 _a6-p">([\s\S]*?)<div class="_3-94 _a6-o">/)?.[1] ?? ''
    const content = decodeEntities(raw.replace(/<br\s*\/?>/g, '\n').replace(/<\/div>\s*<div>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').trim()
    messages.push({ sender_name: h2 || undefined, timestamp_ms: ts, content: content || undefined })
  }
  return { title, participants, messages }
}

/** synced_contacts.html: a agenda do celular que você sincronizou (nome + telefones/emails). */
export function syncedContactsFromHtml(html: string) {
  return blocks(html).map((b) => {
    const field = (label: string) => [...b.matchAll(new RegExp(`${label}<div><div>([\\s\\S]*?)</div></div>`, 'g'))].map((m) => decodeEntities(m[1])).filter(Boolean)
    const name = [...field('First Name'), ...field('Last Name')].join(' ').trim() || null
    const info = field('Contact Information')
    return { name, phones: info.filter((x) => !x.includes('@')), emails: info.filter((x) => x.includes('@')) }
  }).filter((c) => c.name || c.phones.length || c.emails.length)
}
