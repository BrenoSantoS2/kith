import { getDb } from '@/db'
import { finishConnect } from '@/lib/granola/mcp'
import { syncGranola } from '@/lib/granola/sync'
import { reportUsage } from '@/lib/usage-report'
import { after } from 'next/server'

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

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function page(title: string, body: string, status = 200) {
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Kith</title>
<style>
  :root { color-scheme: light dark; --bg: #f6f5f2; --ink: #1c1b19; --muted: #6b6862; --card: #fff; --line: #e4e1da }
  @media (prefers-color-scheme: dark) { :root { --bg: #151513; --ink: #f1efe9; --muted: #a29e95; --card: #1e1d1a; --line: #2e2c28 } }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: var(--bg); color: var(--ink); font: 16px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif }
  main { max-width: 420px; margin: 24px 16px; padding: 28px 28px 24px; background: var(--card); border: 1px solid var(--line); border-radius: 16px }
  h1 { margin: 0 0 8px; font-size: 20px; letter-spacing: -0.01em }
  p { margin: 0; color: var(--muted) }
  b { color: var(--ink); font-weight: 600 }
</style></head><body><main><h1>${esc(title)}</h1><p>${body}</p></main></body></html>`
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
}
