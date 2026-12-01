import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { isDir, walk } from '../shared/fs'
import type { Store } from '../shared/store'
import { components, parseVcards, unescapeText, type VProp } from './parse'

export function importVcard(store: Store, p: string) {
  const files = isDir(p) ? walk(p).filter((f) => /\.vcf$/i.test(f)) : [p]
  if (!files.length) throw new Error(`nenhum .vcf em ${p}`)
  for (const file of files) {
    const cards = parseVcards(fs.readFileSync(file, 'utf8'))
    cards.forEach((card, idx) => {
      try {
        importCard(store, card)
      } catch (e) {
        store.error(`card ${idx + 1}: ${(e as Error).message}`, { file })
      }
    })
  }
}

/** Importa um cartão. `extra` marca a origem (ex.: Google Contatos). Devolve o id e os emails. */
export function importCard(store: Store, card: VProp[], base: Record<string, unknown> = {}): { id: number; emails: string[] } {
  store.inc('cards')
  const get = (n: string) => card.find((p) => p.name === n)
  const all = (n: string) => card.filter((p) => p.name === n)
  const text = (n: string) => {
    const v = get(n)?.value
    return v ? unescapeText(v).trim() || null : null
  }

  const [last, first] = get('N') ? components(get('N')!.value) : []
  const org = get('ORG') ? components(get('ORG')!.value).filter(Boolean).join(' - ') : null
  const phones = all('TEL').map((t) => unescapeText(t.value)).filter((v) => v.trim())
  const emails = all('EMAIL').map((t) => unescapeText(t.value)).filter((v) => v.trim())
  const fullName = [first, last].filter(Boolean).join(' ')
  const display = text('FN') || fullName || org || emails[0] || phones[0] || null

  const uid = text('UID')?.replace(/^urn:uuid:/i, '')
  const source_id = uid || 'h:' + crypto.createHash('sha1').update([display, ...phones, ...emails].join('|')).digest('hex').slice(0, 16)

  const extra: Record<string, unknown> = { ...base }
  if (text('BDAY')) extra.bday = text('BDAY')
  if (text('NOTE')) extra.note = text('NOTE')
  const labels = all('TEL').map((t) => t.params.TYPE?.join(',') ?? null)
  if (labels.some(Boolean)) extra.phone_types = labels

  const id = store.upsertContact({
    source_id, display_name: display, first_name: first || null, last_name: last || null,
    company: org || null, position: text('TITLE'), phones, emails, extra,
  })
  store.inc('phones', phones.length)
  store.inc('emails', emails.length)

  const photo = get('PHOTO')
  if (photo) {
    const v = photo.value.trim()
    let b64: string | null = null
    if (v.startsWith('data:')) b64 = v.slice(v.indexOf(',') + 1)
    else if (photo.params.ENCODING?.some((e) => e === 'B' || e === 'BASE64') || photo.params.TYPE?.includes('BASE64')) b64 = v
    if (b64) {
      const dir = path.join(store.dataDir, 'photos')
      fs.mkdirSync(dir, { recursive: true })
      const file = path.join(dir, `${id}.jpg`)
      fs.writeFileSync(file, Buffer.from(b64.replace(/\s/g, ''), 'base64'))
      store.upsertContact({ source_id, extra: { photo: file } }, true)
      store.inc('photos')
    } else if (/^https?:/.test(v)) {
      store.upsertContact({ source_id, extra: { photo_url: v } }, true)
    }
  }
  return { id, emails }
}
