import { cookies } from 'next/headers'
import { authMode, SESSION_COOKIE, verifySession } from './auth'

// Segunda barreira, perto dos dados: o proxy já filtrou, mas páginas e rotas conferem de novo.

export async function hasSession(): Promise<boolean> {
  return verifySession((await cookies()).get(SESSION_COOKIE)?.value, authMode())
}

export class Unauthorized extends Error {
  readonly status = 401
  constructor() { super('faça login') }
}

export async function requireSession(): Promise<void> {
  if (!(await hasSession())) throw new Unauthorized()
}
