import { GeistMono } from 'geist/font/mono'
import { GeistSans } from 'geist/font/sans'
import { getDb } from '@/db'
import { loadShellData } from '@/lib/shell-data'
import AppShell from './shell/app-shell'
import { BOOT_SCRIPT } from './shell/boot-script'
import './globals.css'
import './shell/shell.css'

export const metadata = { title: 'Kith' }
export const dynamic = 'force-dynamic'

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} /></head>
      <body>
        <AppShell data={loadShellData(getDb())}>{children}</AppShell>
      </body>
    </html>
  )
}
