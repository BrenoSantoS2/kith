// Copia o servidor Next standalone pra Contents/Resources/server depois do pack e antes da assinatura.
// Não dá pra usar extraResources: ele descarta node_modules e quebra os links relativos que o pnpm/Turbopack criam.
const fs = require('node:fs')
const path = require('node:path')

exports.default = async function afterPack(ctx) {
  const app = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`)
  const from = path.join(ctx.packager.projectDir, '.next-desktop', 'standalone')
  const to = path.join(app, 'Contents', 'Resources', 'server')
  if (!fs.existsSync(path.join(from, 'server.js'))) throw new Error('servidor standalone não encontrado: rode pnpm desktop:build')
  fs.rmSync(to, { recursive: true, force: true })
  fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true })
}
