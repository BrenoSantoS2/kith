// Copia o servidor Next standalone pra pasta de recursos do app depois do pack e antes da assinatura:
// Mac: Kith.app/Contents/Resources/server; Windows: resources/server (é o process.resourcesPath do main.cjs).
// Não dá pra usar extraResources: ele descarta node_modules e quebra os links relativos que o pnpm/Turbopack criam.
const fs = require('node:fs')
const path = require('node:path')

exports.default = async function afterPack(ctx) {
  const win = ctx.electronPlatformName === 'win32'
  const from = path.join(ctx.packager.projectDir, '.next-desktop', 'standalone')
  const to = win
    ? path.join(ctx.appOutDir, 'resources', 'server')
    : path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`, 'Contents', 'Resources', 'server')
  if (!fs.existsSync(path.join(from, 'server.js'))) throw new Error('servidor standalone não encontrado: rode pnpm desktop:build')
  fs.rmSync(to, { recursive: true, force: true })
  // no Windows os links do pnpm viram cópias de verdade: o instalador (Squirrel, um .nupkg) não guarda links
  fs.cpSync(from, to, win ? { recursive: true, dereference: true } : { recursive: true, verbatimSymlinks: true })
}
