// Gera o app: build standalone do Next, prepara a pasta do servidor e empacota com o electron-builder.
// Mac:     pnpm desktop:build        (dist-desktop/Kith-arm64.dmg + .zip, assinado e notarizado com as credenciais do .env.local)
// Windows: pnpm desktop:build        (dist-desktop/squirrel-windows: instalador, .nupkg e RELEASES; roda no GitHub Actions)
//          pnpm desktop:build --dir  (só o app, mais rápido pra testar)
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const out = path.join(root, '.next-desktop')
const server = path.join(out, 'standalone')
const run = (cmd, env = {}) => execSync(cmd, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } })

fs.rmSync(out, { recursive: true, force: true })
run('pnpm exec next build', { KITH_DESKTOP_BUILD: '1', NEXT_TELEMETRY_DISABLED: '1' })

// o server.js serve public/ e os estáticos sozinho, se estiverem no lugar
fs.cpSync(path.join(root, 'public'), path.join(server, 'public'), { recursive: true })
fs.cpSync(path.join(out, 'static'), path.join(server, '.next-desktop', 'static'), { recursive: true })

// o trace copia o fonte da raiz junto (por causa dos process.cwd()); em runtime só o build compilado é usado
for (const f of ['app', 'components', 'db', 'importers', 'lib', 'scripts', 'desktop', 'AGENTS.md', 'README.md', 'components.json', 'electron-builder.yml', 'next.config.ts', 'pnpm-lock.yaml', 'postcss.config.mjs', 'tsconfig.json', 'tsconfig.tsbuildinfo', 'vitest.config.ts']) {
  fs.rmSync(path.join(server, f), { recursive: true, force: true })
}

// binários nativos de outras plataformas: não servem aqui (e no Mac quebram a assinatura)
const target = `${process.platform}-${process.arch}`
for (const file of walk(server)) {
  if (/[\\/]prebuilds[\\/]/.test(file) && file.endsWith('.node') && !path.basename(file).startsWith(target)) fs.rmSync(file)
}

// trava de segurança: o app nunca pode levar os dados nem os segredos de quem builda
const leaks = walk(server).filter((f) => /(^|[\\/])\.env/.test(path.relative(server, f)) || /\.db(-wal|-shm)?$/.test(f) || /[\\/]data[\\/]photos[\\/]/.test(f))
if (leaks.length) {
  console.error('\nArquivos que não podem ir pro app:\n' + leaks.map((f) => '  ' + path.relative(root, f)).join('\n'))
  process.exit(1)
}

// Windows: sem assinatura por enquanto (o site avisa do "O Windows protegeu o computador")
if (process.platform === 'win32') {
  // o Squirrel não aceita caminho com mais de 260 caracteres: mostra os mais longos (relativos ao servidor) pra conferir
  const longest = walk(server).map((f) => path.relative(server, f)).sort((a, b) => b.length - a.length).slice(0, 3)
  console.log('\nCaminhos mais longos do servidor:\n' + longest.map((f) => `  ${f.length}  ${f}`).join('\n'))
  run(`pnpm exec electron-builder --win ${process.argv.slice(2).join(' ')}`)
  process.exit(0)
}

// Notarização: lê só as credenciais da Apple do .env.local (nunca entram no app; vão só pro electron-builder).
// Com APPLE_ID + APPLE_APP_SPECIFIC_PASSWORD, liga a notarização; sem elas, o app sai assinado mas não notarizado.
const apple = appleCredentials()
const notarize = !process.argv.includes('--dir') && apple.APPLE_ID && apple.APPLE_APP_SPECIFIC_PASSWORD
console.log(notarize ? '\nNotarização: ligada (Apple ID do .env.local).' : '\nNotarização: desligada (sem APPLE_ID/APPLE_APP_SPECIFIC_PASSWORD no .env.local, ou build --dir).')
run(`pnpm exec electron-builder --mac ${notarize ? '-c.mac.notarize=true ' : ''}${process.argv.slice(2).join(' ')}`, notarize ? apple : {})

function appleCredentials() {
  const file = path.join(root, '.env.local')
  const env = { APPLE_TEAM_ID: '762379L849' }
  if (!fs.existsSync(file)) return env
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*(APPLE_ID|APPLE_APP_SPECIFIC_PASSWORD|APPLE_TEAM_ID)\s*=\s*(.*?)\s*$/.exec(line)
    if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
  return env
}

function walk(dir) {
  const files = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) files.push(...walk(p))
    else files.push(p)
  }
  return files
}
