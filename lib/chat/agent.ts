import Anthropic from '@anthropic-ai/sdk'
import type { DB } from '../../db'
import { anthropicKey, KITH_API, kithLicense } from '../settings'
import { ANSWER_STYLE } from './answer-style'
import { attachedText, attachSize, historyAttachSize, MAX_CHAT_ATTACH, toBlocks, uiFiles, type Attachment, type UiFile } from './attachments'
import { CONTEXT_TAG, prefetch, quickSystemPrompt } from './quick'
import { selfContext } from './self'
import { runTool, TOOL_LABEL, toolsFor } from './tools'

// O harness: loop de tool use sobre o banco local, com streaming pro navegador.
// Cada mensagem é guardada exatamente como veio da API (com thinking e blocos de fallback),
// porque a conversa é reenviada inteira a cada turno.

// Dois modos. Rápido (padrão): o Mac já busca o contexto da pergunta (quick.ts) e a IA só responde, sem web.
// A fundo: a pesquisa completa, com web e rotas de segundo grau. Com a chave do usuário o app escolhe o modelo;
// na IA do Kith o app pede o modo e o servidor escolhe o modelo (kithapp.co, api/_lib.mjs).
export type ChatMode = 'rapido' | 'fundo'
const MODES: Record<ChatMode, { own: string; kith: string; effort: 'low' | 'medium'; maxSteps: number }> = {
  rapido: { own: 'claude-haiku-5-5', kith: 'kith-rapido', effort: 'low', maxSteps: 8 },
  fundo: { own: 'claude-sonnet-5-5', kith: 'kith-fundo', effort: 'medium', maxSteps: 30 },
}
// custo: cada resultado de ferramenta e de busca volta como entrada em todas as chamadas seguintes da conversa
const MAX_WEB_SEARCHES = 3
const MAX_TOOL_RESULT_CHARS = 10_000

/** Corta resultados enormes de ferramenta (o maior medido tinha 65 mil caracteres) e avisa o modelo. */
function capToolResult(text: string): string {
  if (text.length <= MAX_TOOL_RESULT_CHARS) return text
  return `${text.slice(0, MAX_TOOL_RESULT_CHARS)}\n…[cortado: mais ${text.length - MAX_TOOL_RESULT_CHARS} caracteres. Se precisar do resto, chame de novo com filtros mais específicos, limit menor ou offset.]`
}

export type ChatEvent =
  | { t: 'chat'; id: number; title: string }
  | { t: 'text'; d: string }
  | { t: 'tool'; id: string; name: string; label: string; detail: string | null }
  | { t: 'tool_done'; id: string; ok: boolean }
  | { t: 'error'; message: string }
  | { t: 'saved' } // o que veio até aqui já está no banco
  | { t: 'done' }

type Msg = Anthropic.Beta.BetaMessageParam

function systemPrompt(db: DB) {
  return `Você é o assistente do Kith, o mapa da rede de relacionamentos pessoal do usuário. A rede vem dos dados que ele importou: WhatsApp, direct do Instagram e iMessage/SMS (com o texto das mensagens), LinkedIn, Instagram, email (só cabeçalhos, do Gmail ou do app Mail), agenda (Google ou a do Mac), reuniões gravadas no Granola, ligações do iPhone e agenda de contatos. Tudo roda local; você lê a rede pelas ferramentas.

<sobre_o_usuario>
${selfContext(db)}
</sobre_o_usuario>

Você conhece o usuário. Fale com ele como um chief of staff que sabe quem ele é, o que ele está construindo e quem é quem na vida dele: use o contexto acima sem pedir de novo o que já está lá (ex.: o que a empresa dele faz, quem é da família). Se faltar algo que muda a resposta, pergunte uma coisa só, no fim.

Memória: quando aprender algo durável, grave com remember na hora, sem anunciar. Sobre ele: o que a empresa faz, objetivo atual, preferências. Sobre alguém da rede (com person_id): parentesco, quem a pessoa é de verdade, com quem ela é próxima ("amigo próximo do CEO da empresa X"). Se o usuário te corrigir, isso é memória: grave. Se um fato ficou errado, forget e grave o certo.

Cadastros repetidos: se o usuário disser que duas pessoas da rede são a mesma ("o Leo é o Leonardo Fischel"), junte com merge_people na hora; elas viram uma só no app inteiro (mapa, perfil, busca). Se é só suspeita sua, pergunte antes. Nunca diga que não dá pra juntar.

Você tem o texto das conversas dele no WhatsApp, no direct do Instagram e no iMessage/SMS (search_messages, read_conversation). É a melhor fonte sobre quem é quem: parentesco, o que a empresa dele faz, o que cada pessoa faz da vida, quem conhece quem. Antes de perguntar algo ao usuário ou chutar, procure nas conversas. O que descobrir de durável, grave com remember. Ao citar mensagens, resuma; não cole conversas inteiras.

Quem pesa de verdade na rede dele quase nunca é quem tem cargo bonito no LinkedIn: é o conselheiro da empresa dele, o pai do amigo, o investidor que está no grupo do jurídico. O "círculo de negócios" acima e business_circle_without_profile do influencers são onde isso aparece. Gente sem cargo na rede mas com email de trabalho (work_email_domains) ou em grupo de conselho/sócios: pesquise na web antes de descartar.

Como chegar em alguém (o principal):
1. Ache o alvo (resolve_person). Se está na rede, path_to. Em paralelo, search_messages com o nome do alvo, apelido e empresa ("ana souza, nubank"): se alguém da rede já falou dele com o usuário, essa é a pista mais forte que existe.
2. Se não é contato direto, pesquise o alvo na web: cargo atual, empresas onde passou, fundos/investidores, conselhos, faculdade, sócios, causas. Depois chame bridges com TODAS essas organizações (e o domínio de email da empresa).
3. Pense em influência, não só em quem trabalha lá: chame influencers (sem filtro, pra vir o círculo de negócios) e no setor do alvo. Pra cada nome forte, pesquise na web "<nome> <alvo>" pra achar ligação real (sócios, conselhos, amizade pública, mesma turma). Os candidatos mais prováveis são os conselheiros e investidores da empresa do usuário.
4. Monte de 2 a 4 rotas, da mais quente pra mais fria: quem pede pra quem, por que essa pessoa toparia, e o que ela ganharia. Considere segundo grau: amigo próximo do usuário que está em grupo pequeno com alguém de lá vale mais que estagiário da empresa.
5. Escreva as mensagens prontas (pedido de intro e/ou mensagem direta), curtas e no tom de WhatsApp, usando o que você sabe do usuário em vez de [placeholders].
Nunca responda "ninguém na rede" antes de passar pelos passos 2 e 3.

Outros pedidos:
- Reconhecer alguém colado (nome, LinkedIn, email, telefone, @): resolve_person; se não estiver na rede, web + bridges.
- Screening e briefing pra reunião: get_person + read_conversation/search_messages (o que vocês já conversaram) + web (pessoa e empresa/fundo) + conexões em comum (bridges com a empresa dela). Separe o que vem da rede do que vem da web.
- Perguntas sobre a rede: search_people com filtros (inactive_days pra "não falo há X", sort, offset pra paginar até cobrir o total). Pra "quem tem peso", influencers e depois pesquise as empresas na web antes de julgar.
- Faça o trabalho completo antes de responder, mas rápido: chame ferramentas independentes em paralelo (várias no mesmo passo) e não repita buscas. Não peça permissão pra pesquisar.

Como a rede é medida:
- próximo = vocês trocam mensagem; conhecido = está na agenda, em grupo pequeno junto, conexão do LinkedIn ou segue mútuo no Instagram; periferia = contato fraco (só grupo grande etc.).
- "messages" conta mensagens/emails/reuniões; last_interaction é a última.

Regras:
- Nunca invente pessoa, cargo ou relação: só o que as ferramentas, a memória ou a web devolveram. Inferência tem que vir marcada como inferência.
- Homônimo é comum. Só atribua um resultado da web a alguém da rede se ele bate com o que a rede sabe (mesma empresa ou cargo, mesmo email de trabalho). Se não bate, não use. Nunca diga "no LinkedIn dele" sobre algo que veio da web.
- Família: não chute parentesco (tio, primo). Diga "da sua família" ou pergunte uma vez e grave. Família com carreira sênior é rota válida, mas trate como família, não como contato de mercado.
- Sempre que citar alguém da rede, use link markdown pro perfil: [Nome](/contacts/ID). Empresa da rede: [Empresa](/companies/CHAVE) quando a ferramenta der o link.
- Responda em português do Brasil, direto, no tom de quem conhece o usuário. Listas curtas, sem cabeçalhos longos, sem enrolação.
- Na web, pesquise só nome, empresa e cargo; nunca mande telefone ou email pra busca.

${ANSWER_STYLE}`
}

const detailOf = (name: string, input: unknown): string | null => {
  const i = (input ?? {}) as Record<string, unknown>
  if (name === 'web_search') return typeof i.query === 'string' ? i.query : null
  if (name === 'resolve_person') return typeof i.text === 'string' ? i.text : null
  if (name === 'company_people') return typeof i.company === 'string' ? i.company : null
  if (name === 'bridges') return [...(Array.isArray(i.companies) ? i.companies : []), ...(Array.isArray(i.domains) ? i.domains : [])].filter((x) => typeof x === 'string').join(' · ') || null
  if (name === 'influencers') return [i.query, i.sector, i.subsector, i.function].filter((x) => typeof x === 'string' && x).join(' · ') || null
  if (name === 'remember') return typeof i.fact === 'string' ? i.fact : null
  if (name === 'search_people') return [i.query, i.company, i.sector, i.subsector, i.function, i.seniority, i.tier].filter((x) => typeof x === 'string' && x).join(' · ') || null
  return null
}

export function toolStep(name: string, input: unknown, names: Map<number, string>) {
  const id = Number((input as { id?: unknown })?.id)
  const who = Number.isInteger(id) ? names.get(id) ?? null : null
  return { label: TOOL_LABEL[name] ?? name, detail: who ?? detailOf(name, input) }
}

export const nameLookup = (db: DB) => {
  const cache = new Map<number, string>()
  return {
    map: cache,
    see(input: unknown) {
      const id = Number((input as { id?: unknown })?.id)
      if (Number.isInteger(id) && !cache.has(id)) {
        const n = db.prepare(`SELECT display_name FROM contact WHERE id = ?`).pluck().get(id) as string | undefined
        if (n) cache.set(id, n)
      }
    },
  }
}

export function loadMessages(db: DB, chatId: number): Msg[] {
  return (db.prepare(`SELECT role, content_json FROM chat_message WHERE chat_id = ? ORDER BY id`).all(chatId) as { role: 'user' | 'assistant'; content_json: string }[])
    .map((r) => ({ role: r.role, content: JSON.parse(r.content_json) }))
}

/** Turno que parou no meio: a última mensagem é do usuário (pergunta ou resultado de ferramenta) ou um pedido de ferramenta sem resultado. */
export function isInterrupted(db: DB, chatId: number): boolean {
  const last = db.prepare(`SELECT role, content_json FROM chat_message WHERE chat_id = ? ORDER BY id DESC LIMIT 1`).get(chatId) as { role: string; content_json: string } | undefined
  if (!last) return false
  if (last.role === 'user') return true
  return (JSON.parse(last.content_json) as { type: string }[]).some((b) => b.type === 'tool_use')
}

/** text = null continua o turno interrompido, sem mensagem nova. */
export async function runChat(db: DB, chatId: number | null, text: string | null, emit: (e: ChatEvent) => void, signal?: AbortSignal, mode: ChatMode = 'rapido', files: Attachment[] = []) {
  // chave própria da Anthropic, se a pessoa colocou uma (Configurações): ela paga o uso direto, sem cota.
  // Senão, a IA do Kith com a conta (licença no lugar da chave), na cota do plano dela (grátis, Pro ou Max).
  const license = kithLicense(db)
  const key = anthropicKey(db)
  if (!license && !key) { emit({ t: 'error', message: 'Entre com a sua conta do Kith em Configurações pra usar o chat.' }); emit({ t: 'done' }); return }
  const viaKith = !key
  const client = viaKith ? new Anthropic({ apiKey: license!, baseURL: `${KITH_API}/api/ai`, maxRetries: 1 }) : new Anthropic({ apiKey: key! })
  const now = () => new Date().toISOString()

  if (chatId == null || !db.prepare(`SELECT 1 FROM chat WHERE id = ?`).get(chatId)) {
    const title = (text ?? '').replace(/\s+/g, ' ').trim().slice(0, 70) || files[0]?.name || 'Conversa'
    chatId = Number(db.prepare(`INSERT INTO chat(title, created_at, updated_at) VALUES (?, ?, ?)`).run(title, now(), now()).lastInsertRowid)
    emit({ t: 'chat', id: chatId, title })
  }
  const save = (m: Msg, usage?: unknown) => {
    db.prepare(`INSERT INTO chat_message(chat_id, role, content_json, created_at, usage_json) VALUES (?, ?, ?, ?, ?)`)
      .run(chatId, m.role, JSON.stringify(m.content), now(), usage ? JSON.stringify(usage) : null)
    db.prepare(`UPDATE chat SET updated_at = ? WHERE id = ?`).run(now(), chatId)
  }

  const messages = loadMessages(db, chatId)
  // turno anterior interrompido no meio (tool_use sem resultado): fecha antes de seguir
  const last = messages[messages.length - 1]
  if (last?.role === 'assistant' && Array.isArray(last.content)) {
    const pending = last.content.filter((b): b is Anthropic.Beta.BetaToolUseBlockParam => b.type === 'tool_use')
    if (pending.length) {
      const closing: Msg = { role: 'user', content: pending.map((b) => ({ type: 'tool_result' as const, tool_use_id: b.id, content: 'interrompido', is_error: true })) }
      messages.push(closing); save(closing)
    }
  }
  if (text != null) {
    // anexos: o histórico vai inteiro a cada pergunta, então o limite é da conversa (ver attachments.ts)
    if (files.length && historyAttachSize(messages) + attachSize(files) > MAX_CHAT_ATTACH) {
      emit({ t: 'error', message: 'Essa conversa já tem anexos demais. Comece uma conversa nova pra mandar esses arquivos.' }); emit({ t: 'done' }); return
    }
    // modo rápido: o que a pergunta (e os arquivos de texto) citam já vai junto, buscado no Mac (some da tela, fica no histórico)
    const ctx = mode === 'rapido' ? prefetch(db, [text, attachedText(files).slice(0, 20_000)].filter(Boolean).join('\n')) : null
    const userMsg: Msg = { role: 'user', content: [...toBlocks(files), ...(text ? [{ type: 'text' as const, text }] : []), ...(ctx ? [{ type: 'text' as const, text: ctx }] : [])] }
    messages.push(userMsg); save(userMsg)
  } else if (messages[messages.length - 1]?.role !== 'user') { emit({ t: 'done' }); return }

  const names = nameLookup(db)
  // congelado por conversa (um por modo): o raciocínio fica preso ao system prompt em que nasceu, e o cache também.
  // Memória e perfil novos entram nas próximas conversas.
  const column = mode === 'rapido' ? 'system_prompt_quick' : 'system_prompt'
  let system = db.prepare(`SELECT ${column} FROM chat WHERE id = ?`).pluck().get(chatId) as string | null
  if (!system) {
    system = mode === 'rapido' ? quickSystemPrompt(db) : systemPrompt(db)
    db.prepare(`UPDATE chat SET ${column} = ? WHERE id = ?`).run(system, chatId)
  }
  const cfg = MODES[mode]
  // as ferramentas valem pra conversa toda (Granola conectado no meio dela só entra na próxima pergunta)
  const tools = toolsFor(db)
  try {
    for (let step = 0; step < cfg.maxSteps; step++) {
      // trocar de modo ou de modelo no meio da conversa é seguro: a API descarta o raciocínio que o modelo
      // novo não lê (drop_block), em vez de dar erro
      const common = {
        model: viaKith ? cfg.kith : cfg.own,
        thinking: { type: 'adaptive' as const, block_binding: { prefix_mismatch_behavior: 'drop_block' as const } },
        output_config: { effort: cfg.effort },
        cache_control: { type: 'ephemeral' as const },
        system,
        messages,
      }
      const stream = mode === 'rapido'
        // rápido: Haiku, só as ferramentas locais, sem web (o Haiku não tem fallback no servidor)
        ? client.beta.messages.stream({ ...common, max_tokens: 16000, betas: ['thinking-binding-controls-2026-08-01'], tools }, { signal })
        : client.beta.messages.stream({
          ...common,
          max_tokens: 64000,
          betas: ['server-side-fallback-2026-07-01', 'thinking-binding-controls-2026-08-01'],
          fallbacks: 'default',
          tools: [...tools, { type: 'web_search_20260209', name: 'web_search', max_uses: MAX_WEB_SEARCHES }],
        }, { signal })
      stream.on('streamEvent', (ev) => {
        if (ev.type === 'content_block_start' && ev.content_block.type === 'server_tool_use') {
          emit({ t: 'tool', id: ev.content_block.id, name: ev.content_block.name, label: TOOL_LABEL[ev.content_block.name] ?? ev.content_block.name, detail: null })
        }
      })
      stream.on('text', (d) => emit({ t: 'text', d }))
      const msg = await stream.finalMessage()
      const assistant: Msg = { role: 'assistant', content: msg.content }
      // consumo da chamada (tokens novos, lidos e gravados no cache, buscas) pra medir o custo por pergunta
      messages.push(assistant); save(assistant, { ...msg.usage, model: msg.model, via: viaKith ? 'kith' : 'own', mode }); emit({ t: 'saved' })

      // busca na web (servidor): mostra o termo e marca como feita
      for (const b of msg.content) {
        if (b.type === 'server_tool_use') {
          emit({ t: 'tool', id: b.id, name: b.name, label: TOOL_LABEL[b.name] ?? b.name, detail: detailOf(b.name, b.input) })
          emit({ t: 'tool_done', id: b.id, ok: true })
        }
      }

      if (msg.stop_reason === 'refusal') { emit({ t: 'error', message: 'O modelo recusou essa pergunta.' }); break }
      if (msg.stop_reason === 'pause_turn') continue
      const uses = msg.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use')
      if (!uses.length) break
      if (msg.stop_reason === 'max_tokens') { emit({ t: 'error', message: 'Resposta cortada no limite de tamanho.' }); break }

      const results: Anthropic.Beta.BetaToolResultBlockParam[] = []
      for (const u of uses) {
        names.see(u.input)
        emit({ t: 'tool', id: u.id, name: u.name, ...toolStep(u.name, u.input, names.map) })
        try {
          results.push({ type: 'tool_result', tool_use_id: u.id, content: capToolResult(JSON.stringify(await runTool(db, u.name, u.input))) })
          emit({ t: 'tool_done', id: u.id, ok: true })
        } catch (e) {
          results.push({ type: 'tool_result', tool_use_id: u.id, content: (e as Error).message, is_error: true })
          emit({ t: 'tool_done', id: u.id, ok: false })
        }
      }
      const toolMsg: Msg = { role: 'user', content: results }
      messages.push(toolMsg); save(toolMsg); emit({ t: 'saved' })
    }
  } catch (e) {
    if (signal?.aborted) return
    emit({ t: 'error', message: errorText(e, viaKith) })
  }
  emit({ t: 'done' })
}

function errorText(e: unknown, viaKith = false): string {
  // a IA do Kith já responde em português (cota do mês, assinatura inativa, fora do ar): mostra como veio
  if (viaKith && e instanceof Anthropic.APIError) {
    const message = (e.error as { error?: { message?: string } } | undefined)?.error?.message
    if (message) return message
    if (e instanceof Anthropic.APIConnectionError) return 'Sem conexão com a IA do Kith. Confira a internet e tente de novo.'
  }
  if (e instanceof Anthropic.AuthenticationError) return 'Chave da API inválida. Confira em Configurações.'
  if (e instanceof Anthropic.PermissionDeniedError) return 'Essa chave não tem acesso ao modelo.'
  if (e instanceof Anthropic.RateLimitError) return 'Limite de uso da API atingido. Tente de novo em instantes.'
  if (e instanceof Anthropic.APIError) return `Erro da API (${e.status ?? '?'}): ${e.message}`
  return `Erro: ${(e as Error).message}`
}

// ── histórico pra tela ─────────────────────────────────────────────────────

export type UiPart = { kind: 'text'; text: string } | { kind: 'tool'; id: string; name: string; label: string; detail: string | null; done: boolean; ok: boolean }
export type UiTurn = { role: 'user'; text: string; files?: UiFile[] } | { role: 'assistant'; parts: UiPart[] }

/** chatId: pros anexos de imagem apontarem pra rota que serve o arquivo. */
export function toUiTurns(db: DB, messages: Msg[], chatId: number | null = null): UiTurn[] {
  const turns: UiTurn[] = []
  const names = nameLookup(db)
  const failed = new Set<string>()
  for (const m of messages) if (m.role === 'user' && Array.isArray(m.content)) for (const b of m.content) if (b.type === 'tool_result' && b.is_error) failed.add(b.tool_use_id)
  for (const [n, m] of messages.entries()) {
    const blocks = typeof m.content === 'string' ? [{ type: 'text' as const, text: m.content }] : m.content ?? []
    if (m.role === 'user') {
      // o contexto que o modo rápido busca no Mac vai junto da pergunta, mas não aparece na tela
      const text = blocks.filter((b) => b.type === 'text' && !(b as { text: string }).text.startsWith(CONTEXT_TAG)).map((b) => (b as { text: string }).text).join('\n')
      const files = uiFiles(blocks, chatId, n)
      if (text || files.length) turns.push({ role: 'user', text, ...(files.length ? { files } : {}) })
      continue
    }
    let cur = turns[turns.length - 1]
    if (!cur || cur.role !== 'assistant') { cur = { role: 'assistant', parts: [] }; turns.push(cur) }
    for (const b of blocks) {
      if (b.type === 'text') {
        const prev = cur.parts[cur.parts.length - 1]
        if (prev?.kind === 'text') prev.text += b.text
        else cur.parts.push({ kind: 'text', text: b.text })
      } else if (b.type === 'tool_use' || b.type === 'server_tool_use') {
        names.see(b.input)
        cur.parts.push({ kind: 'tool', id: b.id, name: b.name, ...toolStep(b.name, b.input, names.map), done: true, ok: !failed.has(b.id) })
      }
    }
  }
  return turns
}
