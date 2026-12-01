'use client'
// Anexos do lado da tela: lê os arquivos soltos, colados ou escolhidos e prepara pro servidor (lib/chat/attachments.ts).
// Imagens grandes viram WebP de até 1568 px (o tamanho que o Claude enxerga sem reduzir); PDF vai como está.
import { useRef, useState } from 'react'

export type Pending = { id: string; name: string; kind: 'image' | 'pdf' | 'text'; data: string; bytes: number; preview?: string }

/** Mesmo teto do servidor (MAX_CHAT_ATTACH), em caracteres de base64. */
const MAX_TOTAL = 3_200_000
const MAX_PDF_BYTES = 2_300_000
const MAX_TEXT_BYTES = 2_000_000
const MAX_SIDE = 1568
const TEXT_EXT = /\.(csv|tsv|txt|md|markdown|json|vcf|xml|html?|log|yaml|yml)$/i

export const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,application/pdf,.csv,.tsv,.txt,.md,.json,.vcf,text/*'

const mb = (n: number) => `${(n / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`
export const sizeLabel = (bytes: number) => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : mb(bytes))

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

async function readImage(file: File): Promise<Omit<Pending, 'id'>> {
  let bmp: ImageBitmap
  try { bmp = await createImageBitmap(file) } catch {
    throw new Error(/heic|heif/i.test(file.type + file.name) ? `"${file.name}" é HEIC, que não dá pra abrir aqui. Exporte como JPG ou tire um print.` : `Não deu pra abrir a imagem "${file.name}".`)
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
  // já pequena e num formato que a API aceita: vai como veio
  if (scale === 1 && file.size <= 600_000 && /^image\/(png|jpeg|webp)$/.test(file.type)) {
    bmp.close()
    const data = await toBase64(file)
    return { name: file.name, kind: 'image', data, bytes: file.size, preview: `data:${file.type};base64,${data}` }
  }
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', 0.9))
  if (!blob) throw new Error(`Não deu pra preparar a imagem "${file.name}".`)
  const data = await toBase64(blob)
  return { name: file.name, kind: 'image', data, bytes: blob.size, preview: `data:image/webp;base64,${data}` }
}

async function readOne(file: File): Promise<Omit<Pending, 'id'>> {
  const name = file.name || 'arquivo'
  if (file.type.startsWith('image/')) return readImage(file)
  if (file.type === 'application/pdf' || /\.pdf$/i.test(name)) {
    if (file.size > MAX_PDF_BYTES) throw new Error(`"${name}" tem ${mb(file.size)}; o limite é 2 MB. Mande só as páginas que importam.`)
    return { name, kind: 'pdf', data: await toBase64(file), bytes: file.size }
  }
  if (file.type.startsWith('text/') || file.type === 'application/json' || TEXT_EXT.test(name)) {
    if (file.size > MAX_TEXT_BYTES) throw new Error(`"${name}" é grande demais pra ler aqui (${mb(file.size)}).`)
    return { name, kind: 'text', data: await file.text(), bytes: file.size }
  }
  if (/\.(xlsx?|numbers|ods)$/i.test(name)) throw new Error(`Planilha ainda não dá: exporte "${name}" como CSV.`)
  if (/\.(docx?|pages|odt|key|pptx?)$/i.test(name)) throw new Error(`Esse formato ainda não dá: exporte "${name}" como PDF.`)
  throw new Error(`"${name}": dá pra mandar imagem, PDF, CSV ou texto.`)
}

let seq = 0

/** Lista de anexos do campo de mensagem. */
export function useAttachments() {
  const [files, setFiles] = useState<Pending[]>([])
  const [error, setError] = useState<string | null>(null)
  const [reading, setReading] = useState(0)
  // espelho síncrono da lista: as leituras terminam fora de ordem e cada uma precisa ver a lista do momento
  const ref = useRef<Pending[]>([])
  const commit = (next: Pending[]) => { ref.current = next; setFiles(next) }

  async function add(list: Iterable<File>) {
    const incoming = [...list]
    if (!incoming.length) return
    setError(null)
    setReading((n) => n + incoming.length)
    const errors: string[] = []
    for (const f of incoming) {
      try {
        const p: Pending = { id: `f${++seq}`, ...(await readOne(f)) }
        const cur = ref.current
        if (cur.some((x) => x.name === p.name && x.bytes === p.bytes)) continue
        if (cur.length >= 10) { errors.push('Dá pra mandar até 10 arquivos por mensagem.'); continue }
        if (cur.reduce((n, x) => n + x.data.length, 0) + p.data.length > MAX_TOTAL) { errors.push(`"${p.name}" não coube: os anexos de uma mensagem vão até uns 2 MB.`); continue }
        commit([...cur, p])
      } catch (e) { errors.push((e as Error).message) } finally { setReading((n) => n - 1) }
    }
    if (errors.length) setError(errors[0])
  }

  return {
    files, error, reading: reading > 0,
    add,
    remove: (id: string) => commit(ref.current.filter((f) => f.id !== id)),
    clear: () => { commit([]); setError(null) },
    restore: (list: Pending[]) => commit(list),
    dismissError: () => setError(null),
  }
}
