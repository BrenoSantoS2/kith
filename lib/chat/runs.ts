import type { DB } from '../../db'
import { runChat, type ChatEvent, type ChatMode } from './agent'
import type { Attachment } from './attachments'

// Turnos em andamento, independentes da requisição: sair da página não para o agente.
// A tela se reconecta (subscribe) e recebe o que veio desde a última mensagem salva no banco.

type Run = { chatId: number | null; events: ChatEvent[]; listeners: Set<(e: ChatEvent) => void>; abort: AbortController; done: boolean }

const g = globalThis as unknown as { __kithRuns?: Map<number, Run> }
const runs = (g.__kithRuns ??= new Map())

export const isRunning = (chatId: number) => !!runs.get(chatId) && !runs.get(chatId)!.done

/** Começa um turno (text = null continua um turno interrompido). Devolve o run pra assinar. */
export function startRun(db: DB, chatId: number | null, text: string | null, mode: ChatMode = 'rapido', files: Attachment[] = []): Run {
  if (chatId != null && isRunning(chatId)) throw new Error('essa conversa ainda está respondendo')
  const run: Run = { chatId, events: [], listeners: new Set(), abort: new AbortController(), done: false }
  if (chatId != null) runs.set(chatId, run)
  const emit = (e: ChatEvent) => {
    if (e.t === 'chat') { run.chatId = e.id; runs.set(e.id, run) }
    // o que já foi salvo no banco a tela carrega de lá; o buffer guarda só o que veio depois
    if (e.t === 'saved') run.events = run.events.filter((x) => x.t === 'chat')
    else run.events.push(e)
    for (const l of run.listeners) l(e)
  }
  void runChat(db, chatId, text, emit, run.abort.signal, mode, files).finally(() => {
    run.done = true
    for (const l of run.listeners) l({ t: 'done' })
    run.listeners.clear()
    // fica um pouco pra quem reconectar logo depois ainda ver o fim
    setTimeout(() => { if (run.chatId != null && runs.get(run.chatId) === run) runs.delete(run.chatId) }, 60_000)
  })
  return run
}

export function stopRun(chatId: number) {
  runs.get(chatId)?.abort.abort()
}

/** NDJSON com o que já veio (desde o último salvo) e o que vier, até o fim do turno. */
export function streamRun(run: Run, signal?: AbortSignal): ReadableStream<Uint8Array> {
  const enc = new TextEncoder()
  let listener: ((e: ChatEvent) => void) | null = null
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (e: ChatEvent) => { try { controller.enqueue(enc.encode(JSON.stringify(e) + '\n')) } catch { /* cliente saiu */ } }
      const close = () => { if (listener) run.listeners.delete(listener); try { controller.close() } catch { /* já fechado */ } }
      for (const e of run.events) send(e)
      if (run.done) { send({ t: 'done' }); close(); return }
      listener = (e) => { send(e); if (e.t === 'done') close() }
      run.listeners.add(listener)
      signal?.addEventListener('abort', close) // só desliga a tela; o turno continua
    },
    cancel() { if (listener) run.listeners.delete(listener) },
  })
}

export const NDJSON = { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' }

export const getRun = (chatId: number) => runs.get(chatId) ?? null
