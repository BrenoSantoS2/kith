import { openLogoSvg } from '@/db/logos'

/** Logo das bibliotecas abertas (Simple Icons / Iconify logos, CC0), gerado localmente. */
export async function GET(_: Request, { params }: { params: Promise<{ set: string; name: string }> }) {
  const { set, name } = await params
  if (!/^(si|logos)$/.test(set) || !/^[a-z0-9-]+$/.test(name)) return new Response(null, { status: 400 })
  const svg = openLogoSvg(`${set}:${name}`)
  if (!svg) return new Response(null, { status: 404 })
  return new Response(svg, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' } })
}
