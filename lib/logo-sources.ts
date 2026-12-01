// Provedores de logo, em ordem. Roda no navegador: as imagens são embutidas direto do provedor
// (é o que os termos do Brandfetch/Logo.dev pedem), nunca baixadas pelo servidor.
//   1. local: arquivo em public/logos, ou marca das bibliotecas abertas (si:/logos:, via /api/logo)
//   2. Brandfetch por domínio      NEXT_PUBLIC_BRANDFETCH_CLIENT_ID
//   3. Logo.dev por domínio/nome   NEXT_PUBLIC_LOGO_DEV_TOKEN
// O que sai da máquina: nome ou domínio da EMPRESA (nunca de pessoa), pro provedor configurado.

const BRANDFETCH = process.env.NEXT_PUBLIC_BRANDFETCH_CLIENT_ID
const LOGO_DEV = process.env.NEXT_PUBLIC_LOGO_DEV_TOKEN

export type LogoInput = { name: string; logoFile?: string | null; domain?: string | null }

/** Um tamanho só: cada empresa vira UMA URL, cacheada pelo navegador e pelo provedor em todas as telas. */
const PX = 128

export function logoSources({ name, logoFile, domain }: LogoInput): string[] {
  const px = PX
  const out: string[] = []
  const local = logoFile ? (/^(si|logos):/.test(logoFile) ? `/api/logo/${logoFile.replace(':', '/')}` : `/logos/${logoFile}`) : null
  // letreiro branco (feito pra faixa escura) fica ilegível num quadradinho: vira reserva depois dos provedores
  const wordmark = !!logoFile && /-white\.(svg|png)$/.test(logoFile)
  if (local && !wordmark) out.push(local)
  if (domain === 'none') return local ? [local] : []
  if (domain && BRANDFETCH) out.push(`https://cdn.brandfetch.io/domain/${encodeURIComponent(domain)}/w/${px}/h/${px}/fallback/404/icon?c=${BRANDFETCH}`)
  if (LOGO_DEV) {
    const q = `token=${LOGO_DEV}&size=${px}&format=png&fallback=404`
    out.push(domain ? `https://img.logo.dev/${encodeURIComponent(domain)}?${q}` : `https://img.logo.dev/name/${encodeURIComponent(name)}?${q}`)
  }
  if (local && wordmark) out.push(local)
  return out
}

export const logoProviders = { brandfetch: !!BRANDFETCH, logoDev: !!LOGO_DEV }
