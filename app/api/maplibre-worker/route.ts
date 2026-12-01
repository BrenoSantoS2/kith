import fs from 'node:fs'
import path from 'node:path'

// O worker do MapLibre (ESM) procura um arquivo ao lado do bundle, que o Next não emite: servimos daqui.
let cached: string | null = null

export async function GET() {
  cached ??= fs.readFileSync(path.join(process.cwd(), 'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs'), 'utf8')
  return new Response(cached, { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=86400' } })
}
