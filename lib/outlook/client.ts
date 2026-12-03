import crypto from 'node:crypto'
import type { DB } from '../../db'
import { getSetting, setSetting } from '../settings'

// Outlook / Microsoft 365 pelo Microsoft Graph. O Kith é um app "público" registrado na Microsoft (sem segredo): a
// pessoa entra no navegador (OAuth com PKCE) e o retorno vem pro servidor local (http://localhost:<porta>; a
// Microsoft ignora a porta pra localhost). Os tokens ficam só no banco local. Só leitura, e só o básico:
// Calendars.ReadBasic (reuniões sem o texto) e Mail.ReadBasic (cabeçalhos, nunca o corpo).

/** ID do app do Kith na Microsoft (público, não é segredo). KITH_OUTLOOK_CLIENT_ID troca pra testar outro registro. */
export const OUTLOOK_CLIENT_ID = process.env.KITH_OUTLOOK_CLIENT_ID || ''
const AUTH = 'https://login.microsoftonline.com/common/oauth2/v2.0'
const SCOPE = 'offline_access User.Read Calendars.ReadBasic Mail.ReadBasic'
export const GRAPH = 'https://graph.microsoft.com/v1.0'
const LOGIN_TTL = 15 * 60 * 1000

type Auth = { access_token: string; refresh_token: string | null; expires_at: number; email: string | null; redirect_uri: string }
type Pending = { state: string; verifier: string; redirect_uri: string; at: number }

export class OutlookError extends Error {
  constructor(message: string, public code: 'not_connected' | 'expired' | 'admin_consent' | 'denied' | 'rate_limited' | 'failed' = 'failed') { super(message) }
}

const read = <T>(db: DB, key: string): T | null => { const s = getSetting(db, key); if (!s) return null; try { return JSON.parse(s) as T } catch { return null } }
const write = (db: DB, key: string, value: unknown) => setSetting(db, key, value == null ? null : JSON.stringify(value))
const b64url = (buf: Buffer) => buf.toString('base64url')

export const outlookReady = () => !!OUTLOOK_CLIENT_ID
export function outlookStatus(db: DB) {
  const a = read<Auth>(db, 'outlook_auth')
  return { connected: !!a, email: a?.email ?? null, syncedAt: getSetting(db, 'outlook_synced_at'), error: getSetting(db, 'outlook_error') }
}

const ADMIN = 'Sua empresa exige que o administrador aprove o Kith antes de liberar o email e a agenda. Peça pro TI aprovar o app "Kith" (ou conecte uma conta pessoal, como Outlook.com).'

/** Começa o login: devolve o link pro navegador. `port` é a porta do servidor local. */
export function startConnect(db: DB, port: string): string {
  if (!OUTLOOK_CLIENT_ID) throw new OutlookError('o Outlook ainda não está disponível nesta versão do Kith')
  const redirect_uri = `http://localhost${port ? `:${port}` : ''}/api/outlook/callback`
  const verifier = b64url(crypto.randomBytes(32))
  const state = b64url(crypto.randomBytes(16))
  write(db, 'outlook_pending', { state, verifier, redirect_uri, at: Date.now() } satisfies Pending)
  const url = new URL(`${AUTH}/authorize`)
  const params = {
    client_id: OUTLOOK_CLIENT_ID, response_type: 'code', redirect_uri, response_mode: 'query', scope: SCOPE, state, prompt: 'select_account',
    code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256',
  }
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  return url.toString()
}

/** Volta do navegador: troca o código pelos tokens e guarda a conexão. */
export async function finishConnect(db: DB, params: URLSearchParams): Promise<{ email: string | null }> {
  const err = params.get('error')
  if (err) {
    const desc = params.get('error_description') ?? ''
    // AADSTS65001 / 90094 / consent_required: a empresa exige aprovação do administrador
    if (/AADSTS(65001|90094|90095)|consent_required|admin/i.test(`${err} ${desc}`)) throw new OutlookError(ADMIN, 'admin_consent')
    if (err === 'access_denied') throw new OutlookError('o login na Microsoft foi cancelado', 'denied')
    throw new OutlookError(`a Microsoft recusou o login (${desc.split('\n')[0] || err})`, 'denied')
  }
  const pending = read<Pending>(db, 'outlook_pending')
  if (!pending || pending.state !== params.get('state') || Date.now() - pending.at > LOGIN_TTL) throw new OutlookError('esse login expirou. Volte pro Kith e clique em conectar de novo.', 'expired')
  const code = params.get('code')
  if (!code) throw new OutlookError('a Microsoft não mandou o código de acesso')
  const t = await tokenRequest({ client_id: OUTLOOK_CLIENT_ID, grant_type: 'authorization_code', code, redirect_uri: pending.redirect_uri, code_verifier: pending.verifier, scope: SCOPE })
  write(db, 'outlook_pending', null)
  const auth: Auth = { access_token: t.access_token, refresh_token: t.refresh_token ?? null, expires_at: Date.now() + (t.expires_in ?? 3600) * 1000, email: null, redirect_uri: pending.redirect_uri }
  write(db, 'outlook_auth', auth)
  // quem é: o email da conta (pra saber o que é "você" nos emails e convites)
  const me = (await graph(db, '/me?$select=mail,userPrincipalName')) as { mail?: string | null; userPrincipalName?: string | null }
  auth.email = (me.mail || me.userPrincipalName || '').toLowerCase() || null
  write(db, 'outlook_auth', auth)
  setSetting(db, 'outlook_error', null)
  return { email: auth.email }
}

export function disconnect(db: DB) {
  for (const k of ['outlook_auth', 'outlook_pending', 'outlook_synced_at', 'outlook_error']) setSetting(db, k, null)
}

type Token = { access_token: string; refresh_token?: string; expires_in?: number }
async function tokenRequest(form: Record<string, string>): Promise<Token> {
  // sem cabeçalho Origin: a Microsoft trata como app de computador (com Origin, acharia que é um site)
  const res = await fetch(`${AUTH}/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form), signal: AbortSignal.timeout(20_000) }).catch(() => null)
  if (!res) throw new OutlookError('sem resposta da Microsoft: confira a internet e tente de novo')
  const body = (await res.json().catch(() => ({}))) as Partial<Token> & { error?: string; error_description?: string }
  if (body.error === 'invalid_grant' && /AADSTS(65001|90094)/.test(body.error_description ?? '')) throw new OutlookError(ADMIN, 'admin_consent')
  if (body.error === 'invalid_grant') throw new OutlookError('o acesso ao Outlook expirou: conecte de novo', 'expired')
  if (!res.ok || !body.access_token) throw new OutlookError(`a Microsoft recusou o acesso (${body.error ?? `HTTP ${res.status}`})`)
  return body as Token
}

// uma renovação por vez (a Microsoft troca o refresh_token a cada renovação)
let refreshing: Promise<string> | null = null
async function accessToken(db: DB, force = false): Promise<string> {
  const a = read<Auth>(db, 'outlook_auth')
  if (!a) throw new OutlookError('o Outlook não está conectado', 'not_connected')
  if (!force && a.expires_at - Date.now() > 60_000) return a.access_token
  if (!a.refresh_token) { write(db, 'outlook_auth', null); throw new OutlookError('o acesso ao Outlook expirou: conecte de novo', 'expired') }
  refreshing ??= (async () => {
    try {
      const t = await tokenRequest({ client_id: OUTLOOK_CLIENT_ID, grant_type: 'refresh_token', refresh_token: a.refresh_token!, scope: SCOPE })
      write(db, 'outlook_auth', { ...a, access_token: t.access_token, refresh_token: t.refresh_token ?? a.refresh_token, expires_at: Date.now() + (t.expires_in ?? 3600) * 1000 } satisfies Auth)
      return t.access_token
    } catch (e) {
      if ((e as OutlookError).code === 'expired') write(db, 'outlook_auth', null)
      throw e
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

/** GET no Graph (caminho relativo ou o @odata.nextLink inteiro), com renovação do token e espera no limite. */
export async function graph(db: DB, pathOrUrl: string, retried = false): Promise<unknown> {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${GRAPH}${pathOrUrl}`
  for (let attempt = 0; ; attempt++) {
    const token = await accessToken(db, retried && attempt === 0)
    const res = await fetch(url, { headers: { authorization: `Bearer ${token}`, prefer: 'outlook.timezone="UTC"' }, signal: AbortSignal.timeout(60_000) }).catch(() => null)
    if (!res) throw new OutlookError('sem resposta da Microsoft: confira a internet e tente de novo')
    if (res.status === 401 && !retried) return graph(db, pathOrUrl, true)
    if (res.status === 403) throw new OutlookError(ADMIN, 'admin_consent')
    if (res.status === 429 || res.status === 503) {
      if (attempt >= 4) throw new OutlookError('a Microsoft pediu pra esperar um pouco. Tente de novo daqui a alguns minutos.', 'rate_limited')
      const wait = Number(res.headers.get('retry-after'))
      await new Promise((r) => setTimeout(r, Math.min(Number.isFinite(wait) && wait >= 0 ? wait : 10, 60) * 1000))
      continue
    }
    if (!res.ok) throw new OutlookError(`a Microsoft deu erro (HTTP ${res.status})`)
    return res.json()
  }
}
