import crypto from 'node:crypto'
import type { DB } from '../../db'
import { getSetting, setSetting } from '../settings'

// Conexão com o Granola pelo MCP oficial dele (mcp.granola.ai). A pessoa entra com a conta do Granola no navegador
// (OAuth com PKCE; o Kith se registra sozinho no Granola e recebe o retorno no próprio servidor local, 127.0.0.1)
// e o app chama as ferramentas do MCP direto do computador. Os tokens ficam só no banco local (tabela setting):
// nenhum servidor do Kith participa.

export const GRANOLA_MCP = 'https://mcp.granola.ai/mcp'
const AUTH = 'https://mcp-auth.granola.ai/oauth2'
const SCOPE = 'openid email profile offline_access'
const PROTOCOL = '2025-06-18'
/** Quanto tempo o link de login vale depois de aberto. */
const LOGIN_TTL = 15 * 60 * 1000

type Auth = { client_id: string; redirect_uri: string; access_token: string; refresh_token: string | null; expires_at: number; email: string | null; connected_at: string }
type Registered = { client_id: string; redirect_uri: string }
type Pending = { state: string; verifier: string; client_id: string; redirect_uri: string; at: number }

export type GranolaErrorCode = 'not_connected' | 'expired' | 'denied' | 'rate_limited' | 'failed'
export class GranolaError extends Error {
  constructor(message: string, public code: GranolaErrorCode = 'failed') { super(message) }
}

const read = <T>(db: DB, key: string): T | null => {
  const s = getSetting(db, key)
  if (!s) return null
  try { return JSON.parse(s) as T } catch { return null }
}
const write = (db: DB, key: string, value: unknown) => setSetting(db, key, value == null ? null : JSON.stringify(value))
const b64url = (buf: Buffer) => buf.toString('base64url')

export function granolaStatus(db: DB) {
  const a = read<Auth>(db, 'granola_auth')
  return { connected: !!a, email: a?.email ?? null, syncedAt: getSetting(db, 'granola_synced_at'), error: getSetting(db, 'granola_error') }
}

/** Começa o login: registra o Kith no Granola (uma vez por endereço de retorno) e devolve o link pro navegador. */
export async function startConnect(db: DB, origin: string): Promise<string> {
  const redirect_uri = `${origin}/api/granola/callback`
  let client = read<Registered>(db, 'granola_client')
  if (client?.redirect_uri !== redirect_uri) {
    const res = await fetch(`${AUTH}/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'Kith', client_uri: 'https://kithapp.co', redirect_uris: [redirect_uri], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', scope: SCOPE }),
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null)
    const body = res?.ok ? ((await res.json()) as { client_id?: string }) : null
    if (!body?.client_id) throw new GranolaError(`o Granola não respondeu ao pedido de conexão${res ? ` (HTTP ${res.status})` : ''}. Tente de novo em instantes.`)
    client = { client_id: body.client_id, redirect_uri }
    write(db, 'granola_client', client)
  }
  const verifier = b64url(crypto.randomBytes(32))
  const state = b64url(crypto.randomBytes(16))
  write(db, 'granola_pending', { state, verifier, client_id: client.client_id, redirect_uri, at: Date.now() } satisfies Pending)
  const url = new URL(`${AUTH}/authorize`)
  const params = {
    response_type: 'code', client_id: client.client_id, redirect_uri, scope: SCOPE, state, resource: GRANOLA_MCP,
    code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256',
  }
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  return url.toString()
}

/** Volta do navegador: troca o código pelos tokens e guarda a conexão. */
export async function finishConnect(db: DB, params: URLSearchParams): Promise<{ email: string | null }> {
  const pending = read<Pending>(db, 'granola_pending')
  const err = params.get('error')
  if (err) throw new GranolaError(err === 'access_denied' ? 'o login no Granola foi cancelado' : `o Granola recusou o login (${params.get('error_description') || err})`, 'denied')
  if (!pending || pending.state !== params.get('state') || Date.now() - pending.at > LOGIN_TTL) throw new GranolaError('esse login expirou. Volte pro Kith e clique em conectar de novo.', 'expired')
  const code = params.get('code')
  if (!code) throw new GranolaError('o Granola não mandou o código de acesso')
  const tokens = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: pending.redirect_uri, client_id: pending.client_id, code_verifier: pending.verifier, resource: GRANOLA_MCP })
  write(db, 'granola_pending', null)
  const auth: Auth = {
    client_id: pending.client_id, redirect_uri: pending.redirect_uri, access_token: tokens.access_token, refresh_token: tokens.refresh_token ?? null,
    expires_at: Date.now() + (tokens.expires_in ?? 3600) * 1000, email: emailOf(tokens.id_token), connected_at: new Date().toISOString(),
  }
  write(db, 'granola_auth', auth)
  setSetting(db, 'granola_error', null)
  return { email: auth.email }
}

/** Desconecta: revoga o acesso no Granola (se der) e apaga os tokens. O que já foi importado fica. */
export async function disconnect(db: DB) {
  const a = read<Auth>(db, 'granola_auth')
  write(db, 'granola_auth', null)
  for (const k of ['granola_synced_at', 'granola_error']) setSetting(db, k, null)
  if (a?.refresh_token) {
    await fetch(`${AUTH}/revoke`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: a.refresh_token, token_type_hint: 'refresh_token', client_id: a.client_id }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {})
  }
}

type TokenResponse = { access_token: string; refresh_token?: string; expires_in?: number; id_token?: string }
async function tokenRequest(form: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(`${AUTH}/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form), signal: AbortSignal.timeout(20_000),
  }).catch(() => null)
  if (!res) throw new GranolaError('sem resposta do Granola: confira a internet e tente de novo')
  const body = (await res.json().catch(() => ({}))) as Partial<TokenResponse> & { error?: string }
  if (body.error === 'invalid_grant') throw new GranolaError('o acesso ao Granola expirou: conecte de novo', 'expired')
  if (!res.ok || !body.access_token) throw new GranolaError(`o Granola recusou o acesso (${body.error ?? `HTTP ${res.status}`})`)
  return body as TokenResponse
}

/** Email da conta, tirado do id_token (só pra mostrar na tela; não é usado pra autenticar nada). */
function emailOf(idToken: string | undefined): string | null {
  try {
    const claims = JSON.parse(Buffer.from(idToken!.split('.')[1], 'base64url').toString('utf8')) as { email?: unknown }
    return typeof claims.email === 'string' ? claims.email : null
  } catch {
    return null
  }
}

// uma renovação por vez: duas em paralelo gastariam o mesmo refresh_token, e a segunda derrubaria a conexão
let refreshing: Promise<string> | null = null
async function accessToken(db: DB, force = false): Promise<string> {
  const a = read<Auth>(db, 'granola_auth')
  if (!a) throw new GranolaError('o Granola não está conectado', 'not_connected')
  if (!force && a.expires_at - Date.now() > 60_000) return a.access_token
  if (!a.refresh_token) { write(db, 'granola_auth', null); throw new GranolaError('o acesso ao Granola expirou: conecte de novo', 'expired') }
  refreshing ??= (async () => {
    try {
      const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: a.refresh_token!, client_id: a.client_id, resource: GRANOLA_MCP })
      write(db, 'granola_auth', { ...a, access_token: t.access_token, refresh_token: t.refresh_token ?? a.refresh_token, expires_at: Date.now() + (t.expires_in ?? 3600) * 1000 } satisfies Auth)
      return t.access_token
    } catch (e) {
      if ((e as GranolaError).code === 'expired') write(db, 'granola_auth', null)
      throw e
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

type RpcResponse = { id?: number; result?: { content?: { type: string; text?: string }[]; isError?: boolean } & Record<string, unknown>; error?: { message?: string } }

/** Uma sessão do MCP: inicializa uma vez e chama ferramentas (renova o token e reabre a sessão quando precisa). */
export class GranolaSession {
  private session: string | null = null
  private ready = false
  private nextId = 1
  constructor(private db: DB) {}

  /** Chama uma ferramenta e devolve o texto da resposta. */
  async call(name: string, args: Record<string, unknown>): Promise<string> {
    if (!this.ready) await this.init()
    const r = await this.rpc('tools/call', { name, arguments: args })
    const text = (r.result?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n')
    if (r.error) throw new GranolaError(`o Granola deu erro em ${name}: ${r.error.message ?? ''}`.trim())
    if (r.result?.isError) {
      if (/rate.?limit|too many/i.test(text)) throw new GranolaError('o Granola pediu pra esperar um pouco (limite de uso do plano). Tente de novo mais tarde.', 'rate_limited')
      throw new GranolaError(`o Granola respondeu com erro: ${text.slice(0, 300)}`)
    }
    return text
  }

  private async init() {
    this.session = null
    await this.rpc('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'Kith', version: process.env.KITH_APP_VERSION ?? 'dev' } })
    await this.rpc('notifications/initialized', {}, true)
    this.ready = true
  }

  private async rpc(method: string, params: unknown, notify = false, retried = false, refresh = false): Promise<RpcResponse> {
    const token = await accessToken(this.db, refresh)
    const headers: Record<string, string> = {
      'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}`, 'mcp-protocol-version': PROTOCOL,
    }
    if (this.session) headers['mcp-session-id'] = this.session
    const id = notify ? undefined : this.nextId++
    const res = await fetch(GRANOLA_MCP, {
      method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', method, params, ...(id ? { id } : {}) }), signal: AbortSignal.timeout(60_000),
    }).catch(() => null)
    if (!res) throw new GranolaError('sem resposta do Granola: confira a internet e tente de novo')
    const sid = res.headers.get('mcp-session-id')
    if (sid) this.session = sid
    // token vencido: renova uma vez; sessão perdida no servidor: abre outra e repete
    if (res.status === 401 && !retried) return this.rpc(method, params, notify, true, true)
    if (res.status === 404 && method !== 'initialize' && !retried) { await this.init(); return this.rpc(method, params, notify, true) }
    if (res.status === 401) throw new GranolaError('o acesso ao Granola expirou: conecte de novo', 'expired')
    if (res.status === 403) throw new GranolaError('o Granola não liberou o acesso. Em conta Enterprise, o admin do Granola precisa ligar o acesso por MCP.', 'denied')
    if (res.status === 429) throw new GranolaError('o Granola pediu pra esperar um pouco (limite de uso do plano). Tente de novo mais tarde.', 'rate_limited')
    if (notify) return {}
    if (!res.ok) throw new GranolaError(`o Granola deu erro (HTTP ${res.status})`)
    const text = await res.text()
    if (!(res.headers.get('content-type') ?? '').includes('text/event-stream')) return JSON.parse(text) as RpcResponse
    // resposta em SSE: a mensagem com o mesmo id é a resposta (as outras são avisos de progresso)
    for (const line of text.split('\n')) {
      if (!line.startsWith('data:')) continue
      try {
        const m = JSON.parse(line.slice(5)) as RpcResponse
        if (m.id === id) return m
      } catch { /* evento que não é JSON */ }
    }
    throw new GranolaError('o Granola mandou uma resposta incompleta')
  }
}
