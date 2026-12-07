import { GeistMono } from 'geist/font/mono'
import { GeistSans } from 'geist/font/sans'
import { getDb } from '@/db'
import { loadShellData } from '@/lib/shell-data'
import { anthropicKey, kithLicense } from '@/lib/settings'
import { reportUsage } from '@/lib/usage-report'
import { syncGranolaIfStale } from '@/lib/granola/sync'
import { syncKeySourcesIfStale } from '@/lib/meetings/sync'
import { syncOutlookIfStale } from '@/lib/outlook/sync'
import { after } from 'next/server'
import AppShell from './shell/app-shell'
import { BOOT_SCRIPT } from './shell/boot-script'
import Welcome from './welcome'
import { PlatformProvider } from './shell/platform'
import './globals.css'
import './shell/shell.css'

export const metadata = { title: 'Kith' }
export const dynamic = 'force-dynamic'

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const db = getDb()
  // No modo local, mapa e importação abrem sem credenciais. O chat mantém sua própria checagem.
  const localMode = process.env.KITH_LOCAL_MODE === '1'
  const needsAccount = !localMode && !kithLicense(db) && !anthropicKey(db)
  // resumo de uso pro servidor do Kith (fontes conectadas e números, nunca conteúdo), sem atrasar a página
  after(() => reportUsage(db))
  // Granola conectado: traz as reuniões novas sozinho (no máximo a cada 6 horas), sem atrasar a página
  if (!needsAccount) after(async () => { await syncGranolaIfStale(db); await syncKeySourcesIfStale(db); await syncOutlookIfStale(db) })
  return (
    <html lang="pt-BR" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} /></head>
      <body>
        {/* o servidor roda no computador da pessoa: o platform dele é o do usuário (Mac ou Windows) */}
        <PlatformProvider os={process.platform === 'win32' ? 'windows' : 'mac'}>
          {needsAccount ? <Welcome /> : <AppShell data={loadShellData(db)}>{children}</AppShell>}
        </PlatformProvider>
      </body>
    </html>
  )
}
