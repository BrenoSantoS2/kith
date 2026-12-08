import { GeistMono } from 'geist/font/mono'
import { GeistSans } from 'geist/font/sans'
import { authMode } from '@/lib/auth'
import { getDb } from '@/lib/db'
import { hasSession } from '@/lib/session'
import { loadShellData } from '@/lib/shell-data'
import AppShell from './shell/app-shell'
import { BOOT_SCRIPT } from './shell/boot-script'
import './globals.css'
import './shell/shell.css'

export const metadata = { title: 'Kith', robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // sem sessão o proxy só deixa chegar o /login: ele aparece sem a barra lateral e sem tocar no banco
  const signedIn = await hasSession()
  return (
    <html lang="pt-BR" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} /></head>
      <body>
        {signedIn ? <AppShell data={await loadShellData(getDb(), authMode().kind === 'password')}>{children}</AppShell> : children}
      </body>
    </html>
  )
}
