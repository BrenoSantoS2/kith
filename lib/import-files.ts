import AdmZip from 'adm-zip'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Arquivos soltos na tela de Importar (arrastar e soltar): resolve o que chegou num caminho que o importador entende.
//  - app de Mac: chegam os caminhos reais (lidos no lugar, sem cópia);
//  - navegador: os arquivos sobem pro servidor local (/api/import/upload) numa pasta temporária.
// .zip de export (LinkedIn, Instagram, Takeout) é extraído antes; o do WhatsApp o importador já lê direto.

const UPLOADS = path.join(os.tmpdir(), 'kith-upload')

export function uploadDir(id: string) {
  if (!/^[a-z0-9]{12,40}$/.test(id)) throw new Error('upload inválido')
  return path.join(UPLOADS, id)
}

/** Onde gravar um arquivo que subiu: dentro da pasta do upload, nunca fora dela. */
export function uploadTarget(id: string, rel: string) {
  const dir = uploadDir(id)
  const clean = path.normalize(rel).replace(/^[/\\]+/, '')
  const dest = path.join(dir, clean)
  if (!clean || clean.startsWith('..') || path.isAbsolute(clean) || !dest.startsWith(dir + path.sep)) throw new Error('caminho inválido')
  return dest
}

const isZip = (p: string) => /\.zip$/i.test(p) && fs.existsSync(p) && fs.statSync(p).isFile()

function extract(zip: string, out: string) {
  // no Mac, o ditto extrai sem carregar o .zip inteiro na memória (o Takeout pode ter vários GB)
  if (process.platform === 'darwin') execFileSync('/usr/bin/ditto', ['-x', '-k', zip, out])
  else new AdmZip(zip).extractAllTo(out, true)
}

export type DroppedInput = { path?: string; paths?: string[]; uploadId?: string }

/** Caminho final pro importador + o que apagar depois da importação. */
export function prepareImportPath(source: string, input: DroppedInput): { target: string; cleanup: string[] } {
  const cleanup: string[] = []
  let items: string[]
  if (input.uploadId) {
    const dir = uploadDir(input.uploadId)
    if (!fs.existsSync(dir)) throw new Error('Os arquivos não chegaram. Tente soltar de novo.')
    cleanup.push(dir)
    items = fs.readdirSync(dir).filter((n) => !n.startsWith('.')).map((n) => path.join(dir, n))
  } else if (input.paths?.length) {
    items = input.paths
    for (const p of items) if (!fs.existsSync(p)) throw new Error(`Não achei ${p}`)
  } else {
    return { target: input.path ?? '', cleanup }
  }
  if (!items.length) throw new Error('Nada pra importar.')

  // export em .zip (um ou vários, como o Takeout dividido): extrai tudo numa pasta só
  if (source !== 'whatsapp' && items.every(isZip)) {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'kith-zip-'))
    cleanup.push(out)
    for (const z of items) extract(z, out)
    return { target: out, cleanup }
  }
  if (items.length === 1) return { target: items[0], cleanup }
  if (input.uploadId) return { target: uploadDir(input.uploadId), cleanup }
  // vários arquivos/pastas soltos no app: junta numa pasta temporária de atalhos (não copia nada)
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'kith-drop-'))
  cleanup.push(out)
  for (const p of items) fs.symlinkSync(p, path.join(out, path.basename(p)))
  return { target: out, cleanup }
}

export function removeAll(paths: string[]) {
  for (const p of paths) {
    try { fs.rmSync(p, { recursive: true, force: true }) } catch { /* temporário: o sistema limpa depois */ }
  }
}
