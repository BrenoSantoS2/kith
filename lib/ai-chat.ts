import type { exportNetwork } from './manual-network'
import { ManualNetworkError } from './manual-network'

// Chat de IA: recebe uma situação e indica quem da sua rede pode ajudar, só com o que está nas fichas.
// Roda no OpenCode Go (assinatura), no formato OpenAI Chat Completions. As fichas (com notas e histórico)
// vão para o OpenCode a cada pergunta; nada fica gravado aqui.

export const AI_MODEL = 'deepseek-v4.1-flash'
export const AI_URL = 'https://opencode.ai/inference/go/openai/v1/chat/completions'
/** O Go pede que o cliente se identifique com nome próprio, não o da biblioteca HTTP. */
const USER_AGENT = 'kith-chat/1.0'

export const AI_LIMITS = { messages: 40, chars: 8000, interactionsPerPerson: 8 } as const

export type ChatTurn = { role: 'user' | 'assistant'; content: string }

/** Valida o histórico vindo do navegador: alterna usuário/assistente, começa e termina no usuário. */
export function parseChat(body: Record<string, unknown>): ChatTurn[] {
  const raw = body.messages
  if (!Array.isArray(raw) || raw.length === 0) throw new ManualNetworkError('mande pelo menos uma mensagem', 400)
  if (raw.length > AI_LIMITS.messages) throw new ManualNetworkError(`conversa longa demais: no máximo ${AI_LIMITS.messages} mensagens, comece outra`, 400)
  const turns = raw.map((item, i): ChatTurn => {
    if (typeof item !== 'object' || item === null) throw new ManualNetworkError('mensagem inválida', 400)
    const { role, content } = item as Record<string, unknown>
    const expected = i % 2 === 0 ? 'user' : 'assistant'
    if (role !== expected) throw new ManualNetworkError('ordem das mensagens inválida', 400)
    if (typeof content !== 'string' || !content.trim()) throw new ManualNetworkError('mensagem vazia', 400)
    if (content.length > AI_LIMITS.chars) throw new ManualNetworkError(`mensagem aceita no máximo ${AI_LIMITS.chars} caracteres`, 400)
    return { role: expected, content }
  })
  if (turns.at(-1)!.role !== 'user') throw new ManualNetworkError('a última mensagem precisa ser sua', 400)
  return turns
}

type Exported = Omit<Awaited<ReturnType<typeof exportNetwork>>, 'tags'>

/** Uma linha JSON por pessoa, só campos preenchidos. O id é o que o chat usa para linkar a pessoa no mapa. */
export function rosterForAi(data: Exported): string {
  return data.people.map((p) => {
    const row: Record<string, unknown> = { id: p.id, nome: p.name }
    const put = (k: string, v: unknown) => {
      if (v == null || v === '' || (Array.isArray(v) && v.length === 0)) return
      row[k] = v
    }
    put('empresa', p.company)
    put('cargo', p.role)
    put('proximidade', p.closeness)
    put('setores', p.sectors)
    put('grupos', p.circles)
    put('relacao', p.relationshipTypes)
    put('experiencia', p.experience)
    put('alcance_da_rede', p.networkSize)
    put('acesso_a_capital', p.capitalAccess)
    put('notas', p.notes)
    put('ultimo_contato', p.lastContactAt)
    put('proximo_contato', p.nextContactAt)
    // as anotações mais recentes primeiro
    put('historico', [...p.interactions].reverse().slice(0, AI_LIMITS.interactionsPerPerson).map((i) => `${i.date}: ${i.note}`))
    return JSON.stringify(row)
  }).join('\n')
}

const INSTRUCTIONS = `Você é o assistente do Kith, uma rede de relacionamentos que o usuário monta à mão. Ele descreve uma situação (um problema, uma meta, uma apresentação que precisa, um conselho que procura) e você indica as pessoas da rede dele que mais podem ajudar.

Como responder:
- Use só o que está nas fichas abaixo. Não invente cargo, empresa, contato, histórico nem relação entre pessoas. Duas pessoas no mesmo grupo não necessariamente se conhecem.
- Indique de 1 a 5 pessoas, da mais indicada para a menos. Para cada uma, diga em uma ou duas frases por que ela serve, citando o dado da ficha (setor, cargo, nota, histórico, proximidade, acesso a capital).
- Pese a proximidade: alguém próximo e com contato recente costuma ser o melhor primeiro passo. Se a pessoa certa é distante ou está sem contato há muito tempo, diga isso e sugira como reabrir a conversa.
- Quando fizer sentido, sugira o próximo passo concreto (quem procurar primeiro, o que pedir, quem poderia apresentar quem, se as fichas indicarem).
- Se ninguém da rede servir, diga isso com franqueza e diga que perfil faltaria. Se a situação estiver vaga, responda com o melhor que der e faça no máximo uma pergunta para refinar.
- Sempre que citar uma pessoa, escreva o nome como link no formato [Nome](#p:ID), com o id da ficha. Ex.: [Ana Souza](#p:12).
- Português do Brasil, direto, sem enrolação. Use listas curtas e **negrito** com moderação. Nada de tabelas nem títulos grandes.`

/** Marca que separa o texto de uma mensagem de erro no fim do stream. */
export const ERROR_MARK = '\u0000ERRO:'

class ChatError extends Error {}

/** Id de sessão estável por conversa (o Go exige no cabeçalho x-opencode-session). */
export function parseSession(value: unknown): string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(value) ? value : crypto.randomUUID()
}

async function httpError(res: Response): Promise<ChatError> {
  let detail = ''
  try {
    const body = await res.json() as { error?: { message?: unknown } | string; message?: unknown }
    const msg = typeof body.error === 'string' ? body.error : body.error?.message ?? body.message
    if (typeof msg === 'string') detail = msg.trim().slice(0, 200)
  } catch { /* corpo sem JSON */ }
  if (res.status === 401 || res.status === 403) return new ChatError(`O OpenCode recusou a chave (${res.status}). Confira OPENCODE_API_KEY nas variáveis do servidor.${detail ? ` ${detail}` : ''}`)
  if (res.status === 429) return new ChatError(`Limite de uso do OpenCode Go atingido. Espere a janela de 5 horas (ou a semanal) renovar.${detail ? ` ${detail}` : ''}`)
  return new ChatError(`O OpenCode respondeu com erro ${res.status}.${detail ? ` ${detail}` : ''} Tente de novo.`)
}

type Options = { apiKey?: string; fetch?: typeof fetch }

/** Resposta em texto puro, escrita aos poucos. Se algo falha no meio, o stream termina com ERROR_MARK + mensagem. */
export function streamAnswer(data: Exported, turns: ChatTurn[], session: string, options: Options = {}): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  const doFetch = options.fetch ?? fetch
  const apiKey = options.apiKey ?? process.env.OPENCODE_API_KEY
  return new ReadableStream({
    async start(controller) {
      const send = (text: string) => controller.enqueue(encoder.encode(text))
      try {
        if (data.people.length === 0) {
          send('Sua rede ainda está vazia. Cadastre algumas pessoas e me pergunte de novo.')
          return
        }
        if (!apiKey) throw new ChatError('O chat precisa da chave do OpenCode: configure OPENCODE_API_KEY no .env.local ou na Vercel.')
        let res: Response
        try {
          res = await doFetch(AI_URL, {
            method: 'POST',
            headers: {
              authorization: `Bearer ${apiKey}`,
              'content-type': 'application/json',
              'user-agent': USER_AGENT,
              'x-opencode-session': session,
            },
            body: JSON.stringify({
              model: AI_MODEL,
              stream: true,
              max_tokens: 32000,
              messages: [
                { role: 'system', content: INSTRUCTIONS },
                // fichas num bloco fixo logo no começo: o prefixo igual entre perguntas aproveita o cache do provedor
                { role: 'system', content: `Fichas da rede (${data.people.length} pessoas, uma por linha):\n${rosterForAi(data)}` },
                ...turns,
              ],
            }),
          })
        } catch {
          throw new ChatError('Não deu pra falar com o OpenCode agora. Tente de novo.')
        }
        if (!res.ok || !res.body) throw await httpError(res)

        // SSE: linhas "data: {json}", terminando em "data: [DONE]"
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        let finish = null as string | null
        let wrote = false
        const handle = (line: string) => {
          if (!line.startsWith('data:')) return
          const payload = line.slice(5).trim()
          if (!payload || payload === '[DONE]') return
          let chunk: { choices?: { delta?: { content?: unknown }; finish_reason?: unknown }[]; error?: { message?: unknown } }
          try { chunk = JSON.parse(payload) } catch { return }
          if (chunk.error) throw new ChatError(`O OpenCode interrompeu a resposta.${typeof chunk.error.message === 'string' ? ` ${chunk.error.message.slice(0, 200)}` : ''}`)
          const choice = chunk.choices?.[0]
          // reasoning_content (o raciocínio do modelo) fica de fora: só a resposta vai pra tela
          if (typeof choice?.delta?.content === 'string' && choice.delta.content) {
            send(choice.delta.content)
            wrote = true
          }
          if (typeof choice?.finish_reason === 'string') finish = choice.finish_reason
        }
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split(/\r?\n/)
          buffer = lines.pop() ?? ''
          for (const line of lines) handle(line)
        }
        handle(buffer)
        if (finish === 'content_filter') send(`${ERROR_MARK}O provedor bloqueou essa resposta. Tente descrever a situação de outro jeito.`)
        else if (finish === 'length') send('\n\n…(resposta cortada no limite de tamanho)')
        else if (!wrote) send(`${ERROR_MARK}A IA não mandou resposta. Tente de novo.`)
      } catch (error) {
        send(`${ERROR_MARK}${error instanceof ChatError ? error.message : 'Algo deu errado ao gerar a resposta.'}`)
      } finally {
        controller.close()
      }
    },
  })
}
