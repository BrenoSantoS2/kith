// Gera o app de Mac: build standalone do Next, prepara a pasta do servidor e empacota com o electron-builder.
// Uso: pnpm desktop:build            (gera dist-desktop/Kith-<versão>-arm64.dmg, assinado se houver Developer ID no Keychain)
//      pnpm desktop:build --dir      (só o .app, mais rápido pra testar)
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

// binários nativos de outras plataformas: não servem no Mac e quebram a assinatura
for (const file of walk(server)) {
  if (/[\\/]prebuilds[\\/]/.test(file) && file.endsWith('.node') && !path.basename(file).startsWith('darwin-arm64')) fs.rmSync(file)
}

// trava de segurança: o app nunca pode levar os dados nem os segredos de quem builda
const leaks = walk(server).filter((f) => /(^|[\\/])\.env/.test(path.relative(server, f)) || /\.db(-wal|-shm)?$/.test(f) || /[\\/]data[\\/]photos[\\/]/.test(f))
if (leaks.length) {
  console.error('\nArquivos que não podem ir pro app:\n' + leaks.map((f) => '  ' + path.relative(root, f)).join('\n'))
  process.exit(1)
}

run(`pnpm exec electron-builder --mac ${process.argv.slice(2).join(' ')}`)

function walk(dir) {
  const files = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) files.push(...walk(p))
    else files.push(p)
  }
  return files
}
