import { NextResponse, type NextRequest } from 'next/server'
import { authMode, SESSION_COOKIE, verifySession } from './lib/auth'

// Toda página e toda rota de API passa por aqui. Sem sessão válida: página vai para /login, API recebe 401.
// As páginas e rotas conferem a sessão de novo (lib/session.ts); isto é a primeira barreira.

const PUBLIC = new Set(['/login', '/api/session'])

function hostOf(origin: string): string | null {
  try { return new URL(origin).host } catch { return null }
}

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl
  const isApi = pathname.startsWith('/api/')
  const mode = authMode()

  if (mode.kind === 'misconfigured') {
    return new NextResponse(`Kith fora do ar: ${mode.reason}.`, { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } })
  }

  // escrita só vinda deste próprio site
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.get('origin')
    if (origin && hostOf(origin) !== req.headers.get('host')) return new NextResponse('origem recusada', { status: 403 })
  }

  if (PUBLIC.has(pathname)) return NextResponse.next()
  if (await verifySession(req.cookies.get(SESSION_COOKIE)?.value, mode)) return NextResponse.next()

  if (isApi) return NextResponse.json({ error: 'faça login' }, { status: 401 })
  const login = new URL('/login', req.url)
  if (pathname !== '/') login.searchParams.set('next', pathname + search)
  return NextResponse.redirect(login)
}

export const config = {
  // tudo, menos os arquivos estáticos do Next e o ícone
  matcher: ['/((?!_next/static|_next/image|icon.svg|favicon.ico).*)'],
}
