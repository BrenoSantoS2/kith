import type { DB } from '../../db'
import { SECTORS } from '../../db/classify'
import { fold } from '../../importers/shared/normalize'
import type { OwnProfile } from '../profile'
import { getSetting } from '../settings'
import { listMemory } from './memory'

// "Sobre o usuário" pro system prompt: perfil do LinkedIn, família, gente mais próxima, grupos e comunidades,
// mais a memória que o chat foi juntando. Só metadados, nada de conteúdo de mensagem, telefone ou email.

const json = <T,>(s: string | null | undefined, f: T): T => { try { return s ? (JSON.parse(s) as T) : f } catch { return f } }
const PRIMARY = `COALESCE(s.person_id, s.contact_id) = s.contact_id AND s.is_self = 0`
const strip = (s: string) => s.replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

export function selfName(db: DB): string | null {
  const names = db.prepare(`SELECT c.display_name FROM contact c JOIN contact_stats s ON s.contact_id = c.id WHERE s.is_self = 1 AND c.display_name IS NOT NULL`).pluck().all() as string[]
  return names.sort((a, b) => b.length - a.length)[0] ?? null
}

const BUSINESS = ['conselho', 'board', 'socio', 'investidor', 'investor', 'juridico', 'controladoria', 'cap table', 'founders', 'diretoria', 'advisory', 'mentor']

/** Empresas do usuário (LinkedIn): as atuais primeiro. */
function ownCompanies(db: DB): string[] {
  const li = json<OwnProfile | null>(getSetting(db, 'linkedin_profile'), null)
  return (li?.positions ?? []).sort((a, b) => Number(!!a.finished) - Number(!!b.finished))
    .map((p) => fold(p.company ?? '').replace(/[^a-z0-9 ]/g, '').trim()).filter((c) => c.length >= 3)
}

/**
 * Círculo de negócios: próximos/conhecidos nos grupos pequenos da empresa do usuário ou com cara de negócio
 * (conselho, sócios, jurídico...). Pega gente pesada que a rede não sabe o cargo (conselheiro, investidor).
 */
export function businessCircle(db: DB): { id: number; name: string; position: string | null; groups: string[] }[] {
  const keys = [...BUSINESS, ...ownCompanies(db).slice(0, 1)]
  const rows = db.prepare(`
    SELECT DISTINCT COALESCE(s.person_id, s.contact_id) id, t.title FROM thread t
    JOIN thread_member tm ON tm.thread_id = t.id AND tm.active = 1 JOIN contact_stats s ON s.contact_id = tm.contact_id
    WHERE t.is_group = 1 AND COALESCE(t.member_count, 10) <= 20 AND t.title IS NOT NULL AND s.is_self = 0`).all() as { id: number; title: string }[]
  const groups = new Map<number, string[]>()
  for (const r of rows) {
    const t = fold(r.title)
    if (keys.some((k) => t.includes(k))) groups.set(r.id, [...(groups.get(r.id) ?? []), r.title])
  }
  if (!groups.size) return []
  const people = db.prepare(`
    SELECT c.id, c.display_name name, COALESCE(s.position, c.position) position, s.score FROM contact c JOIN contact_stats s ON s.contact_id = c.id
    WHERE c.id IN (SELECT value FROM json_each(?)) AND s.tier IN ('proximo', 'conhecido') AND c.display_name IS NOT NULL AND c.display_name NOT LIKE '%@lid' AND c.display_name NOT LIKE '+%'`).all(JSON.stringify([...groups.keys()])) as { id: number; name: string; position: string | null; score: number }[]
  // mais grupos de negócio primeiro, depois proximidade
  return people.map((p) => ({ ...p, groups: groups.get(p.id)! })).sort((a, b) => b.groups.length - a.groups.length || b.score - a.score)
    .map(({ score: _s, ...p }) => p)
}

export function selfContext(db: DB): string {
  const out: string[] = []
  const full = selfName(db)
  const li = json<OwnProfile | null>(getSetting(db, 'linkedin_profile'), null)

  out.push(`Nome: ${full ?? li?.name ?? 'desconhecido'}`)
  if (li) {
    if (li.headline) out.push(`LinkedIn: ${strip(li.headline)}${li.location ? ` · ${li.location}` : ''}`)
    const pos = li.positions.map((p) => `${p.title ?? '?'} na ${p.company ?? '?'} (${p.started ?? '?'}–${p.finished ?? 'atual'})`)
    if (pos.length) out.push(`Trajetória: ${pos.join('; ')}`)
    if (li.summary) out.push(`Resumo dele no LinkedIn: ${strip(li.summary).slice(0, 600)}`)
  }

  // família: grupos com "família" no nome (pequenos) e próximos com sobrenome igual
  const surnames = (full ?? '').split(/\s+/).slice(1).map(fold).filter((s) => s.length >= 4 && !['silva', 'santos', 'souza', 'oliveira', 'gomes'].includes(s))
  const family = new Map<number, string>()
  for (const r of db.prepare(`
    SELECT DISTINCT COALESCE(s.person_id, s.contact_id) id, c.display_name name, t.title FROM thread t
    JOIN thread_member tm ON tm.thread_id = t.id AND tm.active = 1 JOIN contact_stats s ON s.contact_id = tm.contact_id
    JOIN contact c ON c.id = COALESCE(s.person_id, s.contact_id)
    WHERE t.is_group = 1 AND COALESCE(t.member_count, 99) <= 20 AND kith_fold(t.title) LIKE '%famil%' AND t.title NOT LIKE '%&%' AND s.is_self = 0
      AND c.display_name IS NOT NULL AND c.display_name NOT LIKE '%@lid'`).all() as { id: number; name: string; title: string }[]) {
    // só grupo que é "família" e pouco mais (não "Família Silva & Wealth Planning", "F&B Families")
    if (fold(r.title).replace(/[^a-z]/g, '').length <= 15) family.set(r.id, r.name)
  }
  if (surnames.length) {
    for (const r of db.prepare(`SELECT c.id, c.display_name name FROM contact c JOIN contact_stats s ON s.contact_id = c.id WHERE ${PRIMARY} AND s.tier IN ('proximo', 'conhecido') AND c.display_name IS NOT NULL`).all() as { id: number; name: string }[]) {
      const toks = fold(r.name).split(/\s+/).slice(1)
      if (toks.some((t) => surnames.includes(t))) family.set(r.id, r.name)
    }
  }
  if (family.size) out.push(`Família (grupos de família ou mesmo sobrenome; NÃO chute o parentesco exato, tipo tio/primo: use só o que a memória disser, ou pergunte uma vez e grave): ${[...family].slice(0, 20).map(([id, n]) => `${n} [${id}]`).join(', ')}`)

  const top = db.prepare(`
    SELECT c.id, c.display_name name, COALESCE(s.position, c.position) position, COALESCE(s.company, c.company) company, s.msg_total n
    FROM contact c JOIN contact_stats s ON s.contact_id = c.id WHERE ${PRIMARY} AND s.tier = 'proximo' ORDER BY s.score DESC LIMIT 15`).all() as { id: number; name: string; position: string | null; company: string | null; n: number }[]
  if (top.length) out.push(`Mais próximos (por volume de conversa): ${top.map((p) => `${p.name} [${p.id}]${p.position || p.company ? ` (${[p.position, p.company].filter(Boolean).join(', ')})` : ''} ${p.n} msgs`).join('; ')}`)

  const seniors = db.prepare(`
    SELECT c.id, c.display_name name, COALESCE(s.position, c.position) position, COALESCE(s.company, c.company) company
    FROM contact c JOIN contact_stats s ON s.contact_id = c.id WHERE ${PRIMARY} AND s.tier = 'proximo' AND s.seniority IN ('clevel', 'diretoria') AND s.msg_total >= 5
    ORDER BY s.score DESC LIMIT 15`).all() as { id: number; name: string; position: string | null; company: string | null }[]
  if (seniors.length) out.push(`Seniores com quem conversa de verdade: ${seniors.map((p) => `${p.name} [${p.id}] (${[p.position, p.company].filter(Boolean).join(', ')})`).join('; ')}`)

  const biz = businessCircle(db).slice(0, 20)
  if (biz.length) out.push(`Círculo de negócios (grupos de conselho, sócios, jurídico, da empresa dele; quem está sem cargo aqui costuma ser conselheiro/investidor/mentor, pesquise antes de subestimar): ${biz.map((p) => `${p.name} [${p.id}]${p.position ? ` (${p.position})` : ''} em ${p.groups.slice(0, 3).join(', ')}`).join('; ')}`)

  const circles = (kind: string, n: number) => (db.prepare(`
    SELECT COALESCE(l.name, ci.name) name, ci.size FROM circle ci LEFT JOIN circle_label l ON l.key = ci.key
    WHERE ci.kind = ? AND COALESCE(l.hidden, 0) = 0 ORDER BY ci.score DESC LIMIT ?`).all(kind, n) as { name: string; size: number }[]).map((c) => `${c.name} (${c.size})`).join(', ')
  out.push(`Grupos pequenos mais ativos: ${circles('grupos', 12)}`)
  out.push(`Comunidades (grupos grandes) mais ativas: ${circles('comunidade', 8)}`)

  const sectors = (db.prepare(`SELECT sector, count(*) n FROM contact_stats s WHERE ${PRIMARY} AND s.tier IN ('proximo', 'conhecido') AND sector IS NOT NULL AND sector != 'outros' GROUP BY 1 ORDER BY n DESC LIMIT 8`).all() as { sector: string; n: number }[])
    .map((s) => `${SECTORS[s.sector as keyof typeof SECTORS] ?? s.sector} ${s.n}`).join(', ')
  const tiers = Object.fromEntries((db.prepare(`SELECT tier, count(*) n FROM contact_stats s WHERE ${PRIMARY} GROUP BY tier`).all() as { tier: string; n: number }[]).map((r) => [r.tier, r.n]))
  out.push(`Rede: ${tiers.proximo ?? 0} próximos, ${tiers.conhecido ?? 0} conhecidos, ${tiers.periferia ?? 0} periferia. Setores (próximos+conhecidos): ${sectors}`)

  const mem = listMemory(db)
  out.push(mem.length
    ? `Memória (o que você já aprendeu; a mais recente vale mais; é a fonte mais confiável que você tem):\n${mem.map((m) => `- [${m.id}]${m.person ? ` (sobre ${m.person} [${m.person_id}])` : ''} ${m.text}`).join('\n')}`
    : 'Memória: vazia. Grave com remember o que aprender sobre ele.')
  return out.join('\n')
}
