'use client'
// Chat de IA no mapa: você descreve uma situação e ele indica quem da sua rede pode ajudar.
// Nomes citados viram botões que abrem a pessoa no mapa. A conversa fica só nesta aba.
import { ArrowUp, RotateCcw, Sparkles, Square, X } from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Person } from '@/lib/manual-network'

type Turn = { role: 'user' | 'assistant'; content: string }

const STORE_KEY = 'kith.chat'
const ERROR_MARK = '\u0000ERRO:'
const EXAMPLES = [
  'Quero levantar uma rodada seed para uma startup de saúde. Quem pode ajudar?',
  'Preciso de uma apresentação a alguém de banco de investimento.',
  'Vou contratar um dev sênior. Quem pode indicar alguém?',
]

/** Cada conversa tem um id de sessão estável (o OpenCode Go usa para rotear e aproveitar cache). */
const newSession = () => crypto.randomUUID()

function readStore(): { turns: Turn[]; session: string } {
  try {
    const raw = sessionStorage.getItem(STORE_KEY)
    const parsed = raw ? JSON.parse(raw) as { turns?: unknown; session?: unknown } : {}
    const turns = Array.isArray(parsed.turns) ? parsed.turns.filter((t): t is Turn => !!t && (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string') : []
    return { turns, session: typeof parsed.session === 'string' ? parsed.session : newSession() }
  } catch { return { turns: [], session: newSession() } }
}
function writeStore(turns: Turn[], session: string) {
  try { sessionStorage.setItem(STORE_KEY, JSON.stringify({ turns, session })) } catch { /* ignora */ }
}

export default function AiChat({ people, onPerson, onClose }: { people: Person[]; onPerson: (id: number) => void; onClose: () => void }) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [session, setSession] = useState('')
  const [draft, setDraft] = useState('')
  const [live, setLive] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const names = new Map(people.map((p) => [p.id, p.name]))

  useEffect(() => { const st = readStore(); setTurns(st.turns); setSession(st.session); input.current?.focus() }, [])
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight }) }, [turns, live, error])
  useEffect(() => () => abort.current?.abort(), [])

  async function ask(text: string) {
    const question = text.trim()
    if (!question || live != null) return
    // última resposta com erro não entra no histórico: a pergunta seguinte substitui a que falhou
    const base = turns.at(-1)?.role === 'user' ? turns.slice(0, -1) : turns
    const next: Turn[] = [...base, { role: 'user', content: question }]
    const sid = session || newSession()
    if (!session) setSession(sid)
    setTurns(next)
    writeStore(next, sid)
    setDraft('')
    setError(null)
    setLive('')
    const ctrl = new AbortController()
    abort.current = ctrl
    let answer = ''
    try {
      const res = await fetch('/api/network/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: next, session: sid }), signal: ctrl.signal,
      })
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => null) as { error?: string } | null
        throw new Error(body?.error ?? 'Não deu pra falar com o servidor.')
      }
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        answer += decoder.decode(value, { stream: true })
        const cut = answer.indexOf(ERROR_MARK)
        setLive(cut >= 0 ? answer.slice(0, cut) : answer)
      }
      const cut = answer.indexOf(ERROR_MARK)
      if (cut >= 0) {
        setError(answer.slice(cut + ERROR_MARK.length))
        answer = answer.slice(0, cut)
      }
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) setError(err instanceof Error ? err.message : 'Algo deu errado.')
    } finally {
      abort.current = null
      setLive(null)
      if (answer.trim()) {
        const done: Turn[] = [...next, { role: 'assistant', content: answer.trim() }]
        setTurns(done)
        writeStore(done, sid)
      }
    }
  }

  function reset() {
    abort.current?.abort()
    const sid = newSession()
    setTurns([])
    setSession(sid)
    writeStore([], sid)
    setError(null)
    input.current?.focus()
  }

  const busy = live != null
  return (
    <aside className="map-chat" aria-label="Perguntar à IA">
      <header className="map-chat-head">
        <span className="map-chat-badge"><Sparkles size={14} /></span>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold text-ink">Quem pode ajudar?</div>
          <div className="label !text-[11px]">a IA lê suas fichas e indica pessoas</div>
        </div>
        {turns.length > 0 && <button type="button" className="map-chat-icon" onClick={reset} title="Nova conversa" aria-label="Nova conversa"><RotateCcw size={14} /></button>}
        <button type="button" className="map-chat-icon" onClick={onClose} title="Fechar" aria-label="Fechar"><X size={15} /></button>
      </header>

      <div ref={scroller} className="map-chat-body" aria-live="polite">
        {turns.length === 0 && !busy && (
          <div className="space-y-3">
            <p className="text-[14px] text-metal-700">Descreva a situação: o que você precisa, para quê e qualquer detalhe que importe. A IA procura nas suas fichas quem pode ajudar e explica por quê.</p>
            <div className="flex flex-col gap-2">
              {EXAMPLES.map((e) => <button key={e} type="button" className="map-chat-example" onClick={() => void ask(e)}>{e}</button>)}
            </div>
          </div>
        )}
        {turns.map((t, i) => t.role === 'user'
          ? <div key={i} className="map-chat-user">{t.content}</div>
          : <div key={i} className="map-chat-ai"><Answer text={t.content} names={names} onPerson={onPerson} /></div>)}
        {busy && (
          <div className="map-chat-ai">
            {live ? <Answer text={live} names={names} onPerson={onPerson} /> : <span className="map-chat-thinking">procurando na sua rede<i /><i /><i /></span>}
          </div>
        )}
        {error && <p className="net-error !text-[13px]" role="alert">{error}</p>}
      </div>

      <form className="map-chat-form" onSubmit={(e) => { e.preventDefault(); void ask(draft) }}>
        <textarea ref={input} className="map-chat-input" rows={2} value={draft} maxLength={8000} placeholder="Ex.: preciso de alguém que entenda de crédito rural"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(draft) } }} />
        {busy
          ? <button type="button" className="map-chat-send" onClick={() => abort.current?.abort()} aria-label="Parar" title="Parar"><Square size={13} /></button>
          : <button type="submit" className="map-chat-send" disabled={!draft.trim()} aria-label="Enviar" title="Enviar (Enter)"><ArrowUp size={15} /></button>}
      </form>
      <p className="map-chat-foot">Cada pergunta envia suas fichas e anotações ao OpenCode Go (DeepSeek V4.1 Flash).</p>
    </aside>
  )
}

// ── markdown mínimo: parágrafos, listas, **negrito** e [Nome](#p:ID) ─────────────

const INLINE = /\[([^\]]+)\]\(#p:(\d+)\)|\*\*([^*]+)\*\*/g

function inline(text: string, names: Map<number, string>, onPerson: (id: number) => void): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index))
    if (m[2]) {
      const id = Number(m[2])
      // só vira botão se o id existe na rede; senão fica texto (a IA não pode apontar pra quem não existe)
      out.push(names.has(id)
        ? <button key={m.index} type="button" className="map-chat-person" onClick={() => onPerson(id)} title={`Abrir ${names.get(id)} no mapa`}>{m[1]}</button>
        : m[1])
    } else out.push(<strong key={m.index}>{m[3]}</strong>)
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

function Answer({ text, names, onPerson }: { text: string; names: Map<number, string>; onPerson: (id: number) => void }) {
  const blocks: ReactNode[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  const flush = () => {
    if (!list) return
    const Tag = list.ordered ? 'ol' : 'ul'
    blocks.push(<Tag key={blocks.length}>{list.items.map((it, i) => <li key={i}>{inline(it, names, onPerson)}</li>)}</Tag>)
    list = null
  }
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd()
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line)
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    if (bullet || numbered) {
      const ordered = !!numbered
      if (list && list.ordered !== ordered) flush()
      list ??= { ordered, items: [] }
      list.items.push((bullet ?? numbered)![1])
      continue
    }
    flush()
    if (!line.trim()) continue
    blocks.push(<p key={blocks.length}>{inline(line.replace(/^#+\s*/, ''), names, onPerson)}</p>)
  }
  flush()
  return <>{blocks.map((b, i) => <Fragment key={i}>{b}</Fragment>)}</>
}
