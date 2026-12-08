// Login de uma pessoa só: uma senha (KITH_PASSWORD) e um cookie assinado com HMAC.
// Sem banco e sem serviço externo. Trocar a senha ou o segredo derruba todas as sessões.
// Só Web Crypto, então roda igual no proxy, nas rotas e nas páginas.

export const SESSION_COOKIE = 'kith_session'
export const SESSION_DAYS = 30

type Env = { password?: string; secret?: string; production: boolean }

function env(): Env {
  return {
    password: process.env.KITH_PASSWORD || undefined,
    secret: process.env.KITH_SESSION_SECRET || undefined,
    production: process.env.NODE_ENV === 'production',
  }
}

export type AuthMode =
  /** dev sem senha configurada: abre direto, como o app local */
  | { kind: 'open' }
  | { kind: 'password'; password: string; secret: string }
  /** produção sem senha ou segredo: ninguém entra até configurar */
  | { kind: 'misconfigured'; reason: string }

export function authMode(e: Env = env()): AuthMode {
  if (!e.password) return e.production ? { kind: 'misconfigured', reason: 'KITH_PASSWORD não configurada' } : { kind: 'open' }
  if (e.password.length < 12) return { kind: 'misconfigured', reason: 'KITH_PASSWORD precisa de pelo menos 12 caracteres' }
  if (!e.secret || e.secret.length < 32) return { kind: 'misconfigured', reason: 'KITH_SESSION_SECRET precisa de pelo menos 32 caracteres' }
  return { kind: 'password', password: e.password, secret: e.secret }
}

const enc = new TextEncoder()

function b64url(bytes: ArrayBuffer): string {
  let bin = ''
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** A chave depende da senha e do segredo: mudar qualquer um invalida os cookies antigos. */
async function hmacKey(password: string, secret: string) {
  const material = await crypto.subtle.digest('SHA-256', enc.encode(`${secret}\u0000${password}`))
  return crypto.subtle.importKey('raw', material, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

async function sign(payload: string, password: string, secret: string) {
  return b64url(await crypto.subtle.sign('HMAC', await hmacKey(password, secret), enc.encode(payload)))
}

/** Compara sem vazar pelo tempo: os dois lados passam pelo mesmo HMAC antes. */
async function sameText(a: string, b: string, secret: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const [x, y] = await Promise.all([crypto.subtle.sign('HMAC', key, enc.encode(a)), crypto.subtle.sign('HMAC', key, enc.encode(b))])
  const u = new Uint8Array(x)
  const v = new Uint8Array(y)
  let diff = 0
  for (let i = 0; i < u.length; i++) diff |= u[i] ^ v[i]
  return diff === 0
}

export async function checkPassword(attempt: string, mode = authMode()): Promise<boolean> {
  if (mode.kind !== 'password') return false
  return sameText(attempt, mode.password, mode.secret)
}

/** Valor do cookie: `<expira em ms>.<assinatura>`. */
export async function createSession(mode = authMode(), now = Date.now()): Promise<string> {
  if (mode.kind !== 'password') throw new Error('login com senha não configurado')
  const exp = String(now + SESSION_DAYS * 86400e3)
  return `${exp}.${await sign(exp, mode.password, mode.secret)}`
}

export async function verifySession(value: string | undefined, mode = authMode(), now = Date.now()): Promise<boolean> {
  if (mode.kind === 'open') return true
  if (mode.kind !== 'password' || !value) return false
  const dot = value.indexOf('.')
  if (dot <= 0) return false
  const exp = value.slice(0, dot)
  if (!/^\d{1,16}$/.test(exp) || Number(exp) <= now) return false
  return sameText(value.slice(dot + 1), await sign(exp, mode.password, mode.secret), mode.secret)
}

export const sessionCookie = (value: string) => ({
  name: SESSION_COOKIE,
  value,
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
  maxAge: SESSION_DAYS * 86400,
})

/** Só aceita voltar para um caminho deste site (nada de //outro-site ou URL absoluta). */
export function safeNext(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return '/'
  return raw
}
