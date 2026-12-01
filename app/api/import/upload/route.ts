import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'
import { uploadTarget } from '@/lib/import-files'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * POST /api/import/upload?id=<upload>&rel=<caminho relativo>  (corpo = o arquivo)
 * Usado quando os arquivos são soltos na tela de Importar pelo navegador: grava em disco em streaming
 * (sem carregar na memória) numa pasta temporária do upload; depois /api/import roda com { uploadId }.
 * O servidor do Kith só escuta na própria máquina (127.0.0.1).
 */
export async function POST(req: Request) {
  const url = new URL(req.url)
  let dest: string
  try {
    dest = uploadTarget(url.searchParams.get('id') ?? '', url.searchParams.get('rel') ?? '')
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 })
  }
  if (!req.body) return Response.json({ error: 'arquivo vazio' }, { status: 400 })
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  await pipeline(Readable.fromWeb(req.body as unknown as NodeReadableStream), fs.createWriteStream(dest))
  return Response.json({ ok: true })
}
