import { NextResponse } from 'next/server'
import { authMode, checkPassword, createSession, safeNext, SESSION_COOKIE, sessionCookie } from '@/lib/auth'

export const dynamic = 'force-dynamic'

const MAX_PASSWORD = 1024

/** 303 com Location relativo: o navegador segue no mesmo endereço em que está (o cookie vale para ele). */
const seeOther = (location: string) => new NextResponse(null, { status: 303, headers: { Location: location } })

/** Login: formulário da página /login. */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null)
  const password = form?.get('password')
  const next = safeNext(form?.get('next'))
  const mode = authMode()
  const ok = typeof password === 'string' && password.length <= MAX_PASSWORD && await checkPassword(password, mode)
  if (!ok) {
    // freia tentativa em série; com senha longa, adivinhar segue inviável
    await new Promise((r) => setTimeout(r, 800))
    const q = new URLSearchParams({ erro: '1' })
    if (next !== '/') q.set('next', next)
    return seeOther(`/login?${q}`)
  }
  const res = seeOther(next)
  res.cookies.set(sessionCookie(await createSession(mode)))
  return res
}

/** Sair: apaga o cookie. */
export async function DELETE() {
  const res = new NextResponse(null, { status: 204 })
  res.cookies.delete(SESSION_COOKIE)
  return res
}
