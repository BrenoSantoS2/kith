import type { NextConfig } from 'next'

// Build do app de Mac (scripts/desktop-build.mjs): servidor standalone numa pasta própria, pra não mexer no .next do `next dev`.
const desktop = process.env.KITH_DESKTOP_BUILD === '1'

const config: NextConfig = {
  // as abas antigas viraram a visão Lista do mapa
  async redirects() {
    return ['/companies', '/circles', '/groups', '/raise'].map((source) => ({ source, destination: '/map', permanent: false }))
  },
  serverExternalPackages: ['better-sqlite3', 'simple-icons', '@iconify-json/logos'],
  ...(desktop && {
    output: 'standalone',
    distDir: '.next-desktop',
    // lidos via process.cwd() em runtime: o trace não acha sozinho
    outputFileTracingIncludes: {
      '/**': ['./node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', './node_modules/@iconify-json/logos/icons.json'],
    },
    // nunca empacotar os dados de quem builda (banco, fotos, backups) nem segredos
    outputFileTracingExcludes: {
      '/**': ['./data/**', './fixtures/**', './.env*', './dist-desktop/**'],
    },
  }),
}

export default config
