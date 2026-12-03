import { getDb } from '@/db'
import { finishConnect } from '@/lib/granola/mcp'
import { syncGranola } from '@/lib/granola/sync'
import { reportUsage } from '@/lib/usage-report'
import { after } from 'next/server'
import { callbackPage as page, esc } from '@/lib/callback-page'

export const dynamic = 'force-dynamic'

// Volta do login do Granola, no navegador da pessoa. Guarda a conexão, começa a primeira sincronização (o card do
// Granola no app percebe sozinho) e mostra uma página curta dizendo pra voltar pro Kith.
export async function GET(req: Request) {
  const db = getDb()
  try {
    const { email } = await finishConnect(db, new URL(req.url).searchParams)
    after(async () => {
      await syncGranola(db).catch(() => {}) // o erro fica registrado e aparece no card
      await reportUsage(db, { force: true })
    })
    return page('Granola conectado', `${email ? `Conectado como <b>${esc(email)}</b>. ` : ''}O Kith já está trazendo suas reuniões. Pode fechar esta aba e voltar pro Kith.`)
  } catch (e) {
    return page('Não deu pra conectar o Granola', `${esc((e as Error).message)}`, 400)
  }
}

