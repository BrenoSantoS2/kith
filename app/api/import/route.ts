import { getDb } from '@/db'
import { runImport, SOURCES, type Source } from '@/importers'
import { prepareImportPath, removeAll } from '@/lib/import-files'
import { reportUsage } from '@/lib/usage-report'
import { after } from 'next/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * { source, path?, paths?, uploadId?, me?, dateFormat? }
 * path: caminho digitado (ou vazio = padrão da fonte). paths: arquivos soltos no app de Mac (caminhos reais).
 * uploadId: arquivos soltos no navegador, que subiram antes por /api/import/upload.
 */
export async function POST(req: Request) {
  const { source, path, paths, uploadId, me, dateFormat } = await req.json()
  if (!SOURCES.includes(source)) return Response.json({ error: 'fonte inválida' }, { status: 400 })
  let cleanup: string[] = []
  try {
    const prepared = prepareImportPath(source, { path, paths: Array.isArray(paths) ? paths.filter((p) => typeof p === 'string') : undefined, uploadId })
    cleanup = prepared.cleanup
    const r = runImport(getDb(), source as Source, prepared.target, { me: me || undefined, dateFormat: dateFormat || undefined })
    if (r.status === 'failed') {
      // o motivo vai pra tela na hora (sem o "FATAL:" do registro de erros), com o código quando houver
      if (r.code === 'EPERM' || r.code === 'EACCES') {
        return Response.json({ error: 'O Mac não deixou o Kith ler esse arquivo. Falta dar Acesso Total ao Disco pro Kith.', code: 'needs_disk_access' }, { status: 400 })
      }
      const reason = (r.errors[0]?.msg ?? 'não deu pra importar').replace(/^FATAL:\s*/, '')
      return Response.json({ error: reason, code: r.code ?? 'import_failed' }, { status: 400 })
    }
    // fonte nova ou atualizada: o resumo de uso (só nomes de fonte e números) vai pro servidor depois da resposta
    after(() => reportUsage(getDb(), { force: true }))
    return Response.json({ ...r, errors: r.errors.slice(0, 100) })
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === 'EPERM' || code === 'EACCES') {
      return Response.json({ error: 'O Mac não deixou o Kith ler esse arquivo. Falta dar Acesso Total ao Disco pro Kith.', code: 'needs_disk_access' }, { status: 400 })
    }
    return Response.json({ error: (e as Error).message, code }, { status: 400 })
  } finally {
    removeAll(cleanup)
  }
}
