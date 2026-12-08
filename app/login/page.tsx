import { redirect } from 'next/navigation'
import { safeNext } from '@/lib/auth'
import { hasSession } from '@/lib/session'
import { KithMark } from '../kith-mark'
import './login.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Entrar · Kith' }

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; erro?: string }> }) {
  const { next, erro } = await searchParams
  if (await hasSession()) redirect(safeNext(next))
  return (
    <main className="kith-login">
      <form method="post" action="/api/session" className="kith-login__card">
        <span className="kith-login__mark"><KithMark size={22} /></span>
        <h1 className="text-lead font-semibold text-ink">Entrar no Kith</h1>
        <input type="hidden" name="next" value={safeNext(next)} />
        <label className="kith-login__field">
          <span className="label">senha</span>
          <input type="password" name="password" autoComplete="current-password" required autoFocus className="kith-login__input" />
        </label>
        {erro && <p className="kith-login__error" role="alert">Senha incorreta.</p>}
        <button type="submit" className="btn btn-primary w-full">Entrar</button>
      </form>
    </main>
  )
}
