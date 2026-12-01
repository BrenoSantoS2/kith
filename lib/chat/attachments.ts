import type Anthropic from '@anthropic-ai/sdk'

// Anexos do chat: imagens, PDF e texto (CSV, TXT, vCard...). A tela já manda as imagens reduzidas (WebP, até 1568 px);
// aqui confere o tipo pelos bytes e o tamanho. Ficam no histórico da conversa, que é reenviado inteiro a cada pergunta,
// por isso o limite vale pra conversa toda: na IA do Kith o pedido passa pela Vercel, que recusa corpo acima de 4,5 MB.

export type Attachment = { name: string; kind: 'image' | 'pdf' | 'text'; data: string }
type Block = Anthropic.Beta.BetaContentBlockParam

export const MAX_FILES = 10
/** Soma dos anexos de uma conversa (base64 das imagens e PDFs + caracteres dos textos). */
export const MAX_CHAT_ATTACH = 3_200_000
/** Um arquivo de texto: ~40 mil tokens. O resto é cortado com aviso. */
export const MAX_TEXT_CHARS = 150_000

export class AttachmentError extends Error {}

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const
type ImageType = (typeof IMAGE_TYPES)[number]

/** Tipo real pelos primeiros bytes (a API recusa media_type que não bate com o arquivo). */
function sniff(b64: string): ImageType | 'application/pdf' | null {
  const h = Buffer.from(b64.slice(0, 24), 'base64')
  if (h[0] === 0x89 && h.toString('latin1', 1, 4) === 'PNG') return 'image/png'
  if (h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff) return 'image/jpeg'
  if (h.toString('latin1', 0, 4) === 'GIF8') return 'image/gif'
  if (h.toString('latin1', 0, 4) === 'RIFF' && h.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  if (h.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf'
  return null
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
const cleanName = (s: unknown) => String(s ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 120) || 'arquivo'

/** Valida o que veio da tela. Erros em português, pra mostrar como vieram. */
export function parseAttachments(raw: unknown): Attachment[] {
  if (raw == null) return []
  if (!Array.isArray(raw)) throw new AttachmentError('anexos inválidos')
  if (raw.length > MAX_FILES) throw new AttachmentError(`Dá pra mandar até ${MAX_FILES} arquivos por mensagem.`)
  return raw.map((f: { name?: unknown; kind?: unknown; data?: unknown }) => {
    const name = cleanName(f?.name)
    if (typeof f?.data !== 'string' || !f.data) throw new AttachmentError(`"${name}" veio vazio.`)
    if (f.kind === 'text') {
      const text = f.data.length > MAX_TEXT_CHARS
        ? `${f.data.slice(0, MAX_TEXT_CHARS)}\n…[arquivo cortado: mais ${f.data.length - MAX_TEXT_CHARS} caracteres não couberam]`
        : f.data
      return { name, kind: 'text', data: text }
    }
    if (f.kind !== 'image' && f.kind !== 'pdf') throw new AttachmentError(`"${name}": esse tipo de arquivo não dá. Mande imagem, PDF, CSV ou texto.`)
    if (!BASE64.test(f.data)) throw new AttachmentError(`"${name}" chegou corrompido.`)
    const type = sniff(f.data)
    if (f.kind === 'pdf' ? type !== 'application/pdf' : !type || type === 'application/pdf') {
      throw new AttachmentError(`"${name}" não parece ${f.kind === 'pdf' ? 'um PDF' : 'uma imagem'} de verdade.`)
    }
    return { name, kind: f.kind, data: f.data }
  })
}

export const attachSize = (files: Attachment[]) => files.reduce((n, f) => n + f.data.length, 0)

/** Quanto de anexo a conversa já carrega (o histórico vai inteiro em cada pergunta). */
export function historyAttachSize(messages: Anthropic.Beta.BetaMessageParam[]): number {
  let n = 0
  for (const m of messages) {
    if (m.role !== 'user' || !Array.isArray(m.content)) continue
    for (const b of m.content) if ((b.type === 'image' || b.type === 'document') && 'data' in b.source) n += b.source.data.length
  }
  return n
}

/** Blocos da API. Documentos e imagens vão antes do texto da pergunta, como a Anthropic recomenda. */
export function toBlocks(files: Attachment[]): Block[] {
  return files.map((f): Block => {
    if (f.kind === 'image') return { type: 'image', source: { type: 'base64', media_type: sniff(f.data) as ImageType, data: f.data } }
    if (f.kind === 'pdf') return { type: 'document', title: f.name, source: { type: 'base64', media_type: 'application/pdf', data: f.data } }
    return { type: 'document', title: f.name, source: { type: 'text', media_type: 'text/plain', data: f.data } }
  })
}

/** Texto dos arquivos de texto, pro modo rápido achar quem eles citam. */
export const attachedText = (files: Attachment[]) => files.filter((f) => f.kind === 'text').map((f) => f.data).join('\n')

export type UiFile = { name: string; kind: 'image' | 'pdf' | 'text'; src?: string }

/** Anexos de uma mensagem salva, pra tela. src aponta pra rota que serve o arquivo (n = posição da mensagem na conversa). */
export function uiFiles(blocks: Block[], chatId: number | null, n: number): UiFile[] {
  const out: UiFile[] = []
  blocks.forEach((b, i) => {
    if (b.type === 'image') out.push({ name: 'imagem', kind: 'image', src: chatId != null ? `/api/chat/${chatId}/file?n=${n}&b=${i}` : undefined })
    else if (b.type === 'document') out.push({ name: b.title || 'documento', kind: b.source.type === 'text' ? 'text' : 'pdf' })
  })
  return out
}
