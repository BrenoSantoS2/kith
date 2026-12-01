import { GeistMono } from 'geist/font/mono'
import { GeistSans } from 'geist/font/sans'
import { getDb } from '@/db'
import { loadShellData } from '@/lib/shell-data'
import { anthropicKey, kithLicense } from '@/lib/settings'
import AppShell from './shell/app-shell'
import { BOOT_SCRIPT } from './shell/boot-script'
import Welcome from './welcome'
import './globals.css'
import './shell/shell.css'

export const metadata = { title: 'Kith' }
export const dynamic = 'force-dynamic'

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const db = getDb()
  // primeira vez: sem conta do Kith (nem chave própria da Anthropic), o app pede o login antes de abrir
  const needsAccount = !kithLicense(db) && !anthropicKey(db)
  return (
    <html lang="pt-BR" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} /></head>
      <body>
        {needsAccount ? <Welcome /> : <AppShell data={loadShellData(db)}>{children}</AppShell>}
      </body>
    </html>
  )
}
