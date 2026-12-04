import type { DB } from '../../db'
import { fold } from '../../importers/shared/normalize'
import type { OwnProfile } from '../profile'
import { getSetting } from '../settings'
import { listMemory } from './memory'
import { selfName } from './self'
import { companyPeople, getPerson, pathTo, resolvePerson } from './tools'
import { ANSWER_STYLE } from './answer-style'

// Modo rápido do chat. Antes de chamar a IA, o próprio Mac acha quem (ou que empresa) a pergunta cita e já busca
// perfil, caminho e quem o usuário conhece lá. A IA recebe a pergunta com esse contexto pronto, um prompt curto
// e só as ferramentas locais (sem busca na web): na maioria das perguntas, uma chamada só.
// O modo "a fundo" (agent.ts) continua com a pesquisa completa.

export const CONTEXT_TAG = '<contexto_da_rede>'

const PRIMARY = `COALESCE(s.person_id, s.contact_id) = s.contact_id AND s.is_self = 0`
const MAX_PEOPLE = 3
const MAX_COMPANIES = 2
const MAX_ITEM_CHARS = 3500
const MAX_CONTEXT_CHARS = 10_000

// nomes de empresa que também são palavras comuns numa pergunta
const COMMON = new Set(['freelancer', 'autonomo', 'autonoma', 'self employed', 'self-employed', 'estudante', 'consultor', 'consultoria', 'brasil', 'grupo',
  'casa', 'mercado', 'familia', 'escola', 'universidade', 'empresa', 'startup', 'agencia', 'banco', 'governo', 'saude', 'clinica', 'hospital', 'tech', 'digital'])

/** minúsculas, sem acento e só letras/números separados por um espaço (pra comparar palavra inteira) */
const norm = (s: string) => fold(s).replace(/[^a-z0-9]+/g, ' ').trim()

type NameIndex = { at: number; size: number; people: { id: number; f: string }[]; companies: { name: string; f: string; people: number }[] }
let cache: NameIndex | null = null

function nameIndex(db: DB): NameIndex {
  const size = db.prepare(`SELECT count(*) FROM contact`).pluck().get() as number
  if (cache && cache.size === size && Date.now() - cache.at < 10 * 60_000) return cache
  // todos os nomes, inclusive das fichas unidas (o nome do WhatsApp pode ser outro que o do LinkedIn),
  // cada um apontando pra pessoa principal
  const people = (db.prepare(`
    SELECT DISTINCT COALESCE(s.person_id, s.contact_id) id, c.display_name name FROM contact c JOIN contact_stats s ON s.contact_id = c.id
    WHERE s.is_self = 0 AND c.display_name IS NOT NULL AND c.display_name NOT LIKE '%@%'`).all() as { id: number; name: string }[])
    .map((p) => ({ id: p.id, f: norm(p.name) }))
    .filter((p) => p.f.length >= 6 && p.f.includes(' ')) // nome e sobrenome: primeiro nome sozinho dá falso positivo demais
  const companies = (db.prepare(`SELECT name, people FROM company WHERE name IS NOT NULL ORDER BY people DESC LIMIT 6000`).all() as { name: string; people: number }[])
    .map((c) => ({ name: c.name, people: c.people, f: norm(c.name) }))
    .filter((c) => c.f.length >= 4 && !COMMON.has(c.f))
  return (cache = { at: Date.now(), size, people, companies })
}

// o que o reconhecimento de pessoa já entende: LinkedIn, Instagram, @, email e telefone
// repetições com teto: sem ele, um texto longo sem espaço (CSV anexado) faz a regex voltar atrás em tempo quadrático
const HANDLE = /(https?:\/\/)?(www\.)?(linkedin\.com\/in\/[^\s/?#]+|instagram\.com\/[A-Za-z0-9._]+)|(?<![\w@])@[A-Za-z0-9._]{3,30}|[^\s@<>]{1,64}@[^\s@<>]{1,190}\.[a-z]{2,24}|\+?\d[\d\s().-]{8,18}\d/gi

/** Quem e que empresas a pergunta cita (ids das pessoas, nomes das empresas). */
export function findMentions(db: DB, question: string): { people: number[]; companies: string[]; outside: string[] } {
  const people: number[] = []
  const outside: string[] = []
  const add = (id: number) => { if (!people.includes(id)) people.push(id) }

  // teto: um CSV anexado pode ter milhares de emails e telefones
  for (const m of (question.match(HANDLE) ?? []).slice(0, 40)) {
    // número solto (valor, data) não é telefone: telefone tem pelo menos 10 dígitos
    if (/^[\d\s().+-]+$/.test(m) && m.replace(/\D/g, '').length < 10) continue
    const r = resolvePerson(db, { text: m.trim() }) as { in_network: boolean; people: { id: number }[] }
    if (r.in_network) r.people.slice(0, 2).forEach((p) => add(p.id))
    else outside.push(m.trim())
  }

  const q = ` ${norm(question)} `
  const idx = nameIndex(db)
  // nomes mais longos primeiro: "ana paula souza" ganha de "ana paula"
  const hits = idx.people.filter((p) => q.includes(` ${p.f} `)).sort((a, b) => b.f.length - a.f.length)
  for (const h of hits) add(h.id)

  const companies: string[] = []
  const words = question.trim().split(/\s+/)
  for (const c of idx.companies) {
    if (companies.length >= MAX_COMPANIES) break
    if (!q.includes(` ${c.f} `)) continue
    // empresa de uma palavra só ("Vale", "Natura") é fácil de confundir com palavra comum: só conta escrita
    // com maiúscula e fora do começo da frase
    if (!c.f.includes(' ') && !words.slice(1).some((w) => norm(w) === c.f && /^\p{Lu}/u.test(w))) continue
    // a empresa não pode ser só um pedaço do nome de uma pessoa citada
    if (hits.some((h) => h.f.includes(c.f))) continue
    companies.push(c.name)
  }
  return { people: people.slice(0, MAX_PEOPLE), companies, outside: outside.slice(0, 3) }
}

const clip = (s: string) => (s.length <= MAX_ITEM_CHARS ? s : `${s.slice(0, MAX_ITEM_CHARS)}…[cortado]`)

/** O contexto que vai junto da pergunta no modo rápido, ou null se a pergunta não cita ninguém da rede. */
export function prefetch(db: DB, question: string): string | null {
  const { people, companies, outside } = findMentions(db, question)
  const parts: string[] = []
  for (const id of people) {
    try {
      parts.push(`Pessoa [${id}]:\nperfil: ${clip(JSON.stringify(getPerson(db, { id })))}\ncaminho: ${clip(JSON.stringify(pathTo(db, { id })))}`)
    } catch { /* contato sumiu entre a busca e agora */ }
  }
  for (const name of companies) parts.push(`Empresa "${name}":\n${clip(JSON.stringify(companyPeople(db, { company: name })))}`)
  for (const o of outside) parts.push(`"${o}": não está na rede.`)
  if (!parts.length) return null
  let body = parts.join('\n\n')
  if (body.length > MAX_CONTEXT_CHARS) body = `${body.slice(0, MAX_CONTEXT_CHARS)}…[cortado]`
  return `${CONTEXT_TAG}\nO Kith já buscou no Mac do usuário quem e o que a pergunta cita. Use isto primeiro; chame ferramentas só pro que faltar.\n\n${body}\n</contexto_da_rede>`
}

/** "Sobre o usuário" enxuto: nome, cargo, memória e os mais próximos. O completo fica no modo a fundo. */
function compactSelf(db: DB): string {
  const out: string[] = []
  let li: OwnProfile | null = null
  try { li = JSON.parse(getSetting(db, 'linkedin_profile') ?? 'null') as OwnProfile | null } catch { li = null }
  out.push(`Nome: ${selfName(db) ?? li?.name ?? 'desconhecido'}`)
  if (li?.headline) out.push(`LinkedIn: ${li.headline.replace(/\s+/g, ' ').trim()}`)
  const now = (li?.positions ?? []).filter((p) => !p.finished).map((p) => `${p.title ?? '?'} na ${p.company ?? '?'}`)
  if (now.length) out.push(`Hoje: ${now.join('; ')}`)
  const top = db.prepare(`
    SELECT c.id, c.display_name name FROM contact c JOIN contact_stats s ON s.contact_id = c.id
    WHERE ${PRIMARY} AND s.tier = 'proximo' ORDER BY s.score DESC LIMIT 8`).all() as { id: number; name: string }[]
  if (top.length) out.push(`Mais próximos: ${top.map((p) => `${p.name} [${p.id}]`).join(', ')}`)
  const mem = listMemory(db).slice(-15)
  if (mem.length) out.push(`Memória (a mais recente vale mais):\n${mem.map((m) => `- ${m.person ? `(sobre ${m.person} [${m.person_id}]) ` : ''}${m.text}`).join('\n')}`)
  return out.join('\n')
}

export function quickSystemPrompt(db: DB): string {
  return `Você é o assistente do Kith, o mapa da rede de relacionamentos do usuário, montado com o WhatsApp, iMessage, LinkedIn, Instagram, email, agenda, reuniões, ligações e contatos dele, tudo no computador dele.

<sobre_o_usuario>
${compactSelf(db)}
</sobre_o_usuario>

Este é o modo rápido: responda com o que a rede dele já mostra.
- Quando a pergunta vier com ${CONTEXT_TAG}, comece por ele: é o que o Kith já achou no Mac. Use as ferramentas só pro que faltar, em no máximo duas rodadas.
- Não há busca na web aqui. Se a resposta depende de pesquisa fora da rede (quem é alguém que ele não conhece, onde a pessoa trabalhou, quem investe numa empresa), responda o que a rede mostra e diga numa linha que ele pode clicar em "investigar a fundo" pra pesquisar.
- Como chegar em alguém da rede: diga o caminho mais quente (quem apresenta e por quê) e escreva a mensagem curta, no tom de WhatsApp.
- Nunca invente pessoa, cargo ou relação. Inferência vem marcada como inferência.
- Ao citar alguém da rede, use link markdown pro perfil: [Nome](/contacts/ID). Empresa da rede: [Empresa](/companies/CHAVE) quando a ferramenta der o link.
- Quando aprender algo durável sobre ele ou sobre alguém, grave com remember, sem anunciar.
- Se ele disser que duas pessoas da rede são a mesma (dois cadastros), junte com merge_people: elas viram uma só no app inteiro. Não diga que não dá.
- próximo = vocês trocam mensagem; conhecido = agenda, grupo pequeno, LinkedIn ou Instagram mútuo; periferia = contato fraco.
- Português do Brasil, direto e curto. Listas curtas, sem cabeçalhos longos.

${ANSWER_STYLE}`
}
