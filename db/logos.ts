// Logo de cada empresa, nesta ordem:
//   1. arquivo local em public/logos (os logos feitos à mão, offline)
//   2. domínio -> o navegador embute https://cdn.brandfetch.io/domain/<domínio> (precisa do client ID)
// O domínio vem de: correção do usuário > dicionário abaixo > email corporativo de quem trabalha lá.
// Nada aqui chama a internet: o Brandfetch só é acessado pelo <img> no navegador.

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fold } from './classify'

/** Casa a expressão inteira no nome normalizado da empresa. */
function has(text: string, terms: readonly string[]) {
  return terms.some((t) => new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(text))
}

const LOCAL: [string[], string][] = [
  // "-white": versão branca (feita pra fundo escuro); a UI escurece na exibição.
  [['btg pactual', 'btg'], 'btg-white.svg'], [['safra'], 'safra-white.svg'], [['ubs'], 'ubs-white.svg'], [['moelis'], 'moelis-white.png'],
  [['minerva foods', 'minerva'], 'minerva-white.svg'], [['diageo'], 'diageo-white.svg'], [['johnson & johnson', 'johnson&johnson', 'j&j'], 'johnson-johnson-white.svg'],
  [['google', 'alphabet'], 'google.svg'], [['meta', 'facebook'], 'meta.svg'], [['microsoft'], 'microsoft.svg'], [['apple'], 'apple.svg'],
  [['nvidia'], 'nvidia.svg'], [['uber'], 'uber.svg'], [['openai'], 'openai.svg'], [['anthropic'], 'anthropic.svg'], [['stripe'], 'stripe.svg'],
  [['nike'], 'nike.svg'], [["mcdonald's", 'mcdonalds', 'arcos dorados'], 'mcdonalds.svg'], [['starbucks'], 'starbucks.svg'], [['linkedin'], 'linkedin.svg'],
  [['notion'], 'notion.svg'], [['linear'], 'linear.svg'], [['slack'], 'slack.svg'], [['figma'], 'figma.svg'], [['github'], 'github.svg'],
  [['gitlab'], 'gitlab.svg'], [['deepseek'], 'deepseek.svg'], [['mistral', 'mistral ai'], 'mistral.svg'], [['xai', 'x.ai'], 'xai.svg'],
  [['tiktok', 'bytedance'], 'tiktok.svg'], [['youtube'], 'youtube.svg'], [['reddit'], 'reddit.svg'], [['oura'], 'oura.svg'], [['whoop'], 'whoop.svg'],
  [['firecrawl'], 'firecrawl.svg'], [['trello'], 'trello.svg'], [['clickup'], 'clickup.svg'], [['nora'], 'nora.svg'],
]

// Domínios de empresas conhecidas (conhecimento geral). Chave = expressão no nome.
const DOMAINS: [string[], string][] = [
  [['btg pactual', 'btg'], 'btgpactual.com'], [['xp inc', 'xp investimentos', 'xp'], 'xpi.com.br'], [['itau bba'], 'itaubba.com'],
  [['itau', 'itau unibanco'], 'itau.com.br'], [['bradesco bbi'], 'bradescobbi.com.br'], [['bradesco'], 'bradesco.com.br'], [['safra'], 'safra.com.br'],
  [['santander'], 'santander.com.br'], [['banco do brasil'], 'bb.com.br'], [['nubank', 'nu'], 'nubank.com.br'], [['banco inter', 'inter&co'], 'inter.co'],
  [['c6 bank'], 'c6bank.com.br'], [['genial investimentos'], 'genialinvestimentos.com.br'], [['goldman sachs'], 'goldmansachs.com'],
  [['morgan stanley'], 'morganstanley.com'], [['jp morgan', 'jpmorgan', 'j.p. morgan'], 'jpmorgan.com'], [['bank of america', 'bofa'], 'bankofamerica.com'],
  [['citi', 'citigroup', 'citibank'], 'citi.com'], [['ubs'], 'ubs.com'], [['credit suisse'], 'credit-suisse.com'], [['barclays'], 'barclays.com'],
  [['hsbc'], 'hsbc.com'], [['bnp paribas'], 'bnpparibas.com'], [['lazard'], 'lazard.com'], [['evercore', 'seneca evercore'], 'evercore.com'],
  [['moelis'], 'moelis.com'], [['rothschild'], 'rothschildandco.com'], [['jefferies'], 'jefferies.com'], [['blackrock'], 'blackrock.com'],
  [['vinci', 'vinci compass'], 'vincicompass.com'], [['patria'], 'patria.com'], [['kinea'], 'kinea.com.br'], [['spx'], 'spxcapital.com'],
  [['galapagos capital'], 'galapagoscapital.com'], [['prisma capital'], 'prismacapital.com.br'], [['advent'], 'adventinternational.com'],
  [['carlyle'], 'carlyle.com'], [['blackstone'], 'blackstone.com'], [['kkr'], 'kkr.com'], [['h.i.g. capital', 'hig capital'], 'higcapital.com'],
  [['kaszek'], 'kaszek.com'], [['monashees'], 'monashees.com'], [['canary'], 'canary.com.br'], [['valor capital'], 'valorcapitalgroup.com'],
  [['softbank'], 'softbank.com'], [['atlantico'], 'atlantico.vc'], [['sequoia'], 'sequoiacap.com'], [['a16z', 'andreessen horowitz'], 'a16z.com'],
  [['y combinator'], 'ycombinator.com'], [['endeavor'], 'endeavor.org'],
  [['mckinsey'], 'mckinsey.com'], [['bcg', 'boston consulting group'], 'bcg.com'], [['bain'], 'bain.com'], [['accenture'], 'accenture.com'],
  [['deloitte'], 'deloitte.com'], [['pwc'], 'pwc.com'], [['kpmg'], 'kpmg.com'], [['ey', 'ernst & young'], 'ey.com'], [['oliver wyman'], 'oliverwyman.com'],
  [['falconi'], 'falconi.com'], [['visagio'], 'visagio.com'], [['capgemini'], 'capgemini.com'],
  [['google', 'alphabet'], 'google.com'], [['meta', 'facebook'], 'meta.com'], [['amazon', 'aws'], 'amazon.com'], [['microsoft'], 'microsoft.com'],
  [['apple'], 'apple.com'], [['netflix'], 'netflix.com'], [['uber'], 'uber.com'], [['nvidia'], 'nvidia.com'], [['openai'], 'openai.com'],
  [['anthropic'], 'anthropic.com'], [['ibm'], 'ibm.com'], [['oracle'], 'oracle.com'], [['salesforce'], 'salesforce.com'], [['ifood'], 'ifood.com.br'],
  [['mercado livre', 'mercadolibre'], 'mercadolivre.com.br'], [['stone'], 'stone.com.br'], [['quintoandar'], 'quintoandar.com.br'],
  [['creditas'], 'creditas.com'], [['ebanx'], 'ebanx.com'], [['hotmart'], 'hotmart.com'], [['vtex'], 'vtex.com'], [['totvs'], 'totvs.com'],
  [['brex'], 'brex.com'], [['stripe'], 'stripe.com'], [['deel'], 'deel.com'], [['cursor'], 'cursor.com'], [['cielo'], 'cielo.com.br'],
  [['pinheiro neto'], 'pinheironeto.com.br'], [['machado meyer'], 'machadomeyer.com.br'], [['mattos filho'], 'mattosfilho.com.br'],
  [['lefosse'], 'lefosse.com'], [['tozzini'], 'tozzinifreire.com.br'], [['demarest'], 'demarest.com.br'], [['stocche forbes'], 'stoccheforbes.com.br'],
  [['cescon'], 'cesconbarrieu.com.br'], [['veirano'], 'veirano.com.br'],
  [['ambev'], 'ambev.com.br'], [['ab inbev'], 'ab-inbev.com'], [['natura'], 'natura.com.br'], [['magazine luiza', 'magalu'], 'magazineluiza.com.br'],
  [['minerva foods'], 'minervafoods.com'], [['jbs'], 'jbs.com.br'], [['vale'], 'vale.com'], [['petrobras'], 'petrobras.com.br'], [['raizen'], 'raizen.com.br'],
  [['embraer'], 'embraer.com'], [['unilever'], 'unilever.com'], [['nestle'], 'nestle.com'], [['mars'], 'mars.com'], [['diageo'], 'diageo.com'],
  [['red bull'], 'redbull.com'], [['ferrari'], 'ferrari.com'], [['jhsf'], 'jhsf.com.br'], [['cyrela'], 'cyrela.com.br'],
  [['globo'], 'globo.com'], [['espn'], 'espn.com'], [['conde nast'], 'condenast.com'], [['exame'], 'exame.com'],
  [['insper'], 'insper.edu.br'], [['inteli'], 'inteli.edu.br'], [['fgv'], 'fgv.br'], [['usp'], 'usp.br'], [['unicamp'], 'unicamp.br'],
  [['espm'], 'espm.br'], [['ibmec'], 'ibmec.br'], [['mackenzie'], 'mackenzie.br'], [['harvard'], 'harvard.edu'], [['stanford'], 'stanford.edu'],
  [['mit'], 'mit.edu'], [['columbia'], 'columbia.edu'], [['nyu'], 'nyu.edu'], [['avenues'], 'avenues.org'], [['northeastern'], 'northeastern.edu'],
  [['faap'], 'faap.br'],
]

/** Emails que não dizem nada sobre a empresa. */
export const GENERIC_EMAIL = new Set([
  'gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.com.br', 'outlook.com', 'outlook.com.br', 'live.com', 'msn.com', 'yahoo.com', 'yahoo.com.br',
  'icloud.com', 'me.com', 'mac.com', 'uol.com.br', 'bol.com.br', 'terra.com.br', 'ig.com.br', 'globo.com', 'protonmail.com', 'proton.me', 'aol.com', 'gmx.com',
])

export function localLogoFor(companyKey: string): string | null {
  const k = fold(companyKey)
  return LOCAL.find(([names]) => has(k, names))?.[1] ?? null
}

export function knownDomainFor(companyKey: string): string | null {
  const k = fold(companyKey)
  return DOMAINS.find(([names]) => has(k, names))?.[1] ?? null
}

/** "btgpactual.com" de "https://www.BTGPactual.com/br" ; null se não parecer domínio. */
export function cleanDomain(input: string | null | undefined): string | null {
  if (!input) return null
  const d = input.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0]
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) ? d : null
}

// ── Bibliotecas abertas (CC0), empacotadas no app: Simple Icons e @iconify-json/logos ──────────
// Mesma abordagem do joinlet: nada sai da máquina e não precisa de chave. Fortes em tech/consumo,
// fracas em bancos/gestoras/escritórios (na rede medida: ~4% das empresas). Casa só nome IDÊNTICO.

/** Nomes que existem nas bibliotecas mas costumam ser outra empresa ("Neon" lá é o banco de dados). */
const AMBIGUOUS = new Set(['neon', 'circle', 'lotus', 'stone', 'mars', 'pax', 'index', 'nu', 'x', 'ey', 'bv', 'inter', 'enter', 'dot', 'art', 'golf', 'africa'])

type LogosSet = { icons: Record<string, { body: string; width?: number; height?: number }>; width?: number; height?: number }
let logosSet: LogosSet | null = null
/** O JSON do @iconify-json/logos (lido uma vez). Caminho direto: require.resolve não é confiável dentro do bundle do Next. */
function iconifyLogos(): LogosSet {
  if (!logosSet) {
    const candidates = [path.join(process.cwd(), 'node_modules/@iconify-json/logos/icons.json')]
    try { candidates.push(createRequire(import.meta.url).resolve('@iconify-json/logos/icons.json')) } catch { /* ignora */ }
    const file = candidates.find((f) => fs.existsSync(f))
    logosSet = file ? (JSON.parse(fs.readFileSync(file, 'utf8')) as LogosSet) : { icons: {} }
  }
  return logosSet
}

type OpenIndex = { byName: Map<string, string> }
let openIndex: OpenIndex | null = null
const flat = (s: string) => fold(s).replace(/[^a-z0-9]+/g, ' ').trim()

function loadOpenIndex(): OpenIndex {
  if (openIndex) return openIndex
  const byName = new Map<string, string>()
  try {
    const require = createRequire(import.meta.url)
    const si = require('simple-icons') as Record<string, { slug?: string; title?: string }>
    for (const v of Object.values(si)) {
      if (!v?.slug || !v.title) continue
      for (const k of [flat(v.title), flat(v.title).replace(/ /g, '')]) if (!byName.has(k)) byName.set(k, `si:${v.slug}`)
    }
    for (const name of Object.keys(iconifyLogos().icons)) {
      const base = name.replace(/-(icon|wordmark)$/, '')
      for (const k of [base.replace(/-/g, ' '), base.replace(/-/g, '')]) if (!byName.has(k)) byName.set(k, `logos:${name}`)
    }
  } catch {
    // pacotes ausentes: segue sem essa camada
  }
  openIndex = { byName }
  return openIndex
}

/** "si:nubank" / "logos:microsoft-icon" quando o nome da empresa bate exatamente com uma marca das bibliotecas. */
export function openLogoFor(companyName: string): string | null {
  const f = flat(companyName)
  if (f.length < 3 || AMBIGUOUS.has(f)) return null
  const idx = loadOpenIndex().byName
  return idx.get(f) ?? idx.get(f.replace(/ /g, '')) ?? null
}

/** SVG de uma marca das bibliotecas abertas (servido por /api/logo). */
export function openLogoSvg(ref: string): string | null {
  const require = createRequire(import.meta.url)
  const [set, name] = ref.split(':')
  try {
    if (set === 'si') {
      const si = require('simple-icons') as Record<string, { slug?: string; path?: string; hex?: string }>
      const icon = Object.values(si).find((v) => v?.slug === name)
      if (!icon?.path) return null
      // cor oficial, a não ser que seja clara demais pro fundo claro
      const hex = icon.hex ?? '1B1E21'
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      const fill = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.75 ? '#1B1E21' : `#${hex}`
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${fill}"><path d="${icon.path}"/></svg>`
    }
    if (set === 'logos') {
      const logos = iconifyLogos()
      const icon = logos.icons[name]
      if (!icon) return null
      const w = icon.width ?? logos.width ?? 256, h = icon.height ?? logos.height ?? 256
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${icon.body}</svg>`
    }
  } catch {
    return null
  }
  return null
}

/** "Empresas" que não são empresa: buscar logo pelo nome devolveria qualquer coisa. */
const PLACEHOLDERS = ['stealth startup', 'stealth', 'stealth mode', 'autonomo', 'autonoma', 'freelancer', 'freelance', 'self employed', 'self-employed',
  'empreendimento proprio', 'negocio proprio', 'confidential', 'confidencial', 'independent', 'independente', 'retired', 'aposentado', 'aposentada',
  'em busca de oportunidades', 'open to work', 'consultor independente', 'independent consultant']

export function isPlaceholderCompany(companyKey: string): boolean {
  const k = fold(companyKey).replace(/[^a-z0-9 -]+/g, ' ').replace(/\s+/g, ' ').trim()
  return PLACEHOLDERS.some((p) => k === p || k.startsWith(`${p} `))
}
