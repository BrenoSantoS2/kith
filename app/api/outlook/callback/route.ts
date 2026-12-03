import { getDb } from '@/db'
import { callbackPage, esc } from '@/lib/callback-page'
import { finishConnect } from '@/lib/outlook/client'
import { syncOutlook } from '@/lib/outlook/sync'
import { reportUsage } from '@/lib/usage-report'
import { after } from 'next/server'

export const dynamic = 'force-dynamic'

// Volta do login da Microsoft, no navegador da pessoa: guarda a conexão, começa a primeira sincronização e mostra
// uma página curta dizendo pra voltar pro Kith.
export async function GET(req: Request) {
  const db = getDb()
  try {
    const { email } = await finishConnect(db, new URL(req.url).searchParams)
    after(async () => {
      await syncOutlook(db).catch(() => {}) // o erro fica registrado e aparece no card
      await reportUsage(db, { force: true })
    })
    return callbackPage('Outlook conectado', `${email ? `Conectado como <b>${esc(email)}</b>. ` : ''}O Kith já está trazendo suas reuniões e emails. Pode fechar esta aba e voltar pro Kith.`)
  } catch (e) {
    return callbackPage('Não deu pra conectar o Outlook', esc((e as Error).message), 400)
  }
}
