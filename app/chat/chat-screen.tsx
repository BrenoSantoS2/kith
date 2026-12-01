'use client'
import { ArrowUp, ChevronDown, KeyRound, Plus, Sparkles, Square, Telescope, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { isValidElement, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { ChatEvent, UiPart, UiTurn } from '@/lib/chat/agent'
import { initials } from '@/lib/initials'
import { Briefcase, Hourglass, LinkedinLogo, NavigationArrow, type Icon as PhosphorIcon } from '@phosphor-icons/react'
import { useActiveIndicator, useGlide } from '../shell/glide'
import { GoogleIcon } from '@/components/google-icon'
import { KITH_API } from '@/lib/settings'
import { KithMarkGlare } from '../kith-mark-glare'
import { KeyField } from '../settings/key-field'
import { StatusButton, type Status } from '../status-button'
import { Bubble } from './bubble'
import './chat.css'

export type ChatListItem = { id: number; title: string; updatedAt: string }

const SUGGESTIONS: { text: string; Icon: PhosphorIcon }[] = [
  { text: 'Como eu chego no CEO do Nubank?', Icon: NavigationArrow },
  { text: 'Quem eu conheço em fundos de VC e com quem eu realmente falo?', Icon: Briefcase },
  { text: 'Cola aqui um LinkedIn e eu te digo se você conhece e quem é', Icon: LinkedinLogo },
  { text: 'Quem é próximo meu e eu não falo há mais de 6 meses?', Icon: Hourglass },
]

export default function ChatScreen({ chatId, chats: initialChats, initial, hasKey, running = false, interrupted = false }: {
  chatId: number | null; chats: ChatListItem[]; initial: UiTurn[]; hasKey: boolean; running?: boolean; interrupted?: boolean
}) {
  const [turns, setTurns] = useState<UiTurn[]>(initial)
  const [chats, setChats] = useState(initialChats)
  const [current, setCurrent] = useState(chatId)
  const [text, setText] = useState('')
  const [keyOk, setKeyOk] = useState(hasKey)
  const [justSaved, setJustSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stalled, setStalled] = useState(interrupted && !running)
  // "a fundo" vale só pra próxima pergunta (cada uma conta nas investigações do plano)
  const [deep, setDeep] = useState(false)
  // a última pergunta desta sessão e o modo dela: depois de uma resposta rápida, dá pra investigar a mesma pergunta a fundo
  const [lastAsk, setLastAsk] = useState<{ text: string; mode: 'rapido' | 'fundo' } | null>(null)
  const abort = useRef<AbortController | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const stick = useRef(true)

  // rola junto enquanto a resposta chega, a menos que a pessoa tenha subido
  useEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [turns])
  useEffect(() => { input.current?.focus() }, [])
  useEffect(() => {
    const el = input.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [text])

  /** Edita a última resposta (a do turno em andamento). */
  const patchLast = (fn: (parts: UiPart[]) => UiPart[]) =>
    setTurns((ts) => {
      const last = ts[ts.length - 1]
      if (!last || last.role !== 'assistant') return ts
      return [...ts.slice(0, -1), { role: 'assistant', parts: fn(last.parts) }]
    })

  const onEvent = (e: ChatEvent) => {
    if (e.t === 'chat') {
      setCurrent(e.id)
      setChats((cs) => [{ id: e.id, title: e.title, updatedAt: new Date().toISOString() }, ...cs.filter((c) => c.id !== e.id)])
      window.history.replaceState(null, '', `/chat/${e.id}`)
    } else if (e.t === 'text') {
      patchLast((ps) => {
        const last = ps[ps.length - 1]
        return last?.kind === 'text' ? [...ps.slice(0, -1), { ...last, text: last.text + e.d }] : [...ps, { kind: 'text', text: e.d }]
      })
    } else if (e.t === 'tool') {
      patchLast((ps) => {
        const i = ps.findIndex((p) => p.kind === 'tool' && p.id === e.id)
        const part: UiPart = { kind: 'tool', id: e.id, name: e.name, label: e.label, detail: e.detail, done: false, ok: true }
        if (i < 0) return [...ps, part]
        const prev = ps[i] as Extract<UiPart, { kind: 'tool' }>
        return ps.map((p, j) => (j === i ? { ...prev, detail: e.detail ?? prev.detail } : p))
      })
    } else if (e.t === 'tool_done') {
      patchLast((ps) => ps.map((p) => (p.kind === 'tool' && p.id === e.id ? { ...p, done: true, ok: e.ok } : p)))
    } else if (e.t === 'error') {
      setError(e.message)
    }
  }

  /** Garante que a última vez é de uma resposta (pra os eventos terem onde cair). */
  const ensureAssistant = () => setTurns((ts) => (ts[ts.length - 1]?.role === 'assistant' ? ts : [...ts, { role: 'assistant', parts: [] }]))

  async function send(raw: string, forced?: 'rapido' | 'fundo') {
    const msg = raw.trim()
    if (!msg || busy) return
    const mode = forced ?? (deep ? 'fundo' : 'rapido')
    setText(''); setDeep(false); setLastAsk({ text: msg, mode })
    setTurns((ts) => [...ts, { role: 'user', text: msg }, { role: 'assistant', parts: [] }])
    await stream(() => fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chatId: current, text: msg, mode }), signal: abort.current!.signal }))
  }

  /** Continua um turno que parou (servidor reiniciou etc.). */
  const resume = () => { if (current == null) return; ensureAssistant(); void stream(() => fetch(`/api/chat/${current}/stream`, { method: 'POST', signal: abort.current!.signal })) }

  // turno ainda rodando no servidor (saiu e voltou): reconecta
  useEffect(() => {
    if (!running || chatId == null) return
    ensureAssistant()
    void stream(() => fetch(`/api/chat/${chatId}/stream`, { signal: abort.current!.signal }))
    return () => abort.current?.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function stop() {
    if (current != null) void fetch(`/api/chat/${current}/stop`, { method: 'POST' })
    abort.current?.abort()
  }

  async function stream(open: () => Promise<Response>) {
    setError(null)
    setStalled(false)
    stick.current = true
    setBusy(true)
    const ctrl = new AbortController()
    abort.current = ctrl
    try {
      const res = await open()
      if (res.status === 204) return
      if (!res.ok || !res.body) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`)
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let nl: number
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim()
          buf = buf.slice(nl + 1)
          if (line) onEvent(JSON.parse(line) as ChatEvent)
        }
      }
    } catch (e) {
      if (!ctrl.signal.aborted) setError((e as Error).message)
    } finally {
      // ferramentas que ficaram abertas (parou no meio) não giram pra sempre
      patchLast((ps) => ps.map((p) => (p.kind === 'tool' && !p.done ? { ...p, done: true } : p)))
      setBusy(false)
      abort.current = null
      input.current?.focus()
    }
  }

  async function remove(id: number) {
    if (!confirm('Apagar essa conversa?')) return
    await fetch(`/api/chat/${id}`, { method: 'DELETE' })
    setChats((cs) => cs.filter((c) => c.id !== id))
    if (id === current) window.location.href = '/chat'
  }

  const empty = turns.length === 0
  const list = useGlide()
  const activeChat = chats.findIndex((c) => c.id === current)
  const indicator = useActiveIndicator(list.host, activeChat, [chats.length])

  return (
    <div className="kc">
      <aside className="kc-list">
        <Link href="/chat" className="kc-new"><Plus size={15} /> Nova conversa</Link>
        <div ref={list.host} className="kc-list__items" {...list.bind}>
          {list.box && <span className="kith-glide" style={{ transform: `translateY(${list.box.top}px)`, height: list.box.height }} />}
          {activeChat >= 0 && <span ref={indicator} className="kith-sidebar__indicator" />}
          {chats.map((c) => (
            <div key={c.id} data-glide className="kc-list__item" data-active={c.id === current || undefined}>
              <Link href={`/chat/${c.id}`} className="truncate" title={c.title}>{c.title}</Link>
              <button type="button" onClick={() => remove(c.id)} aria-label="Apagar conversa"><Trash2 size={13} /></button>
            </div>
          ))}
          {!chats.length && <p className="label px-3 py-2">Suas conversas aparecem aqui.</p>}
        </div>
      </aside>

      <section className="kc-main">
        <div ref={scroller} className="kc-scroll" onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}>
          <div className="kc-thread">
            {empty ? (
              <div className="kc-empty">
                <KithMarkGlare height={150} className="kc-empty__mark" />
                <h1 className="text-lead font-semibold text-ink">O que você quer saber da sua rede?</h1>
                <p className="text-[15px] text-metal-600">Chegar em alguém, reconhecer uma pessoa, fazer screening ou só perguntar quem você conhece.</p>
                {(!keyOk || justSaved) && <GetAi onSaved={() => { setKeyOk(true); setJustSaved(true) }} />}
                {keyOk && (
                  <div className="kc-suggest" data-enter={justSaved || undefined}>
                    {SUGGESTIONS.map(({ text, Icon }) => (
                      <button key={text} type="button" onClick={() => send(text)}>
                        <Icon size={18} weight="fill" className="kc-suggest__icon" aria-hidden />
                        <span>{text}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : turns.map((t, i) => t.role === 'user'
              ? <Bubble key={i} mine><div className="kc-text kc-text--plain">{t.text}</div></Bubble>
              : <AssistantTurn key={i} parts={t.parts} live={busy && i === turns.length - 1} />)}
            {!busy && !error && lastAsk?.mode === 'rapido' && turns[turns.length - 1]?.role === 'assistant' && (
              <button type="button" className="kc-deeper" onClick={() => send(lastAsk.text, 'fundo')}
                title="Pesquisa na web e rotas de segundo grau. Conta nas investigações do plano.">
                <Telescope size={14} />investigar a fundo
              </button>
            )}
            {stalled && !busy && (
              <div className="kc-error">A resposta parou no meio. <button type="button" className="underline" onClick={resume}>Continuar resposta</button></div>
            )}
            {error && <div className="kc-error">{error}{/Configurações|chave/i.test(error) && <> · <Link href="/settings" className="underline">abrir</Link></>}</div>}
          </div>
        </div>

        <form className="kc-composer" onSubmit={(e) => { e.preventDefault(); send(text) }}>
          <textarea ref={input} value={text} rows={1} disabled={!keyOk}
            placeholder={keyOk ? 'Pergunte sobre alguém, cole um LinkedIn, email ou telefone…' : 'Assine o Kith Pro pra usar o chat'}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text) } }} />
          <button type="button" className="kc-deep" aria-pressed={deep} disabled={!keyOk || busy} onClick={() => setDeep((d) => !d)}
            title="Investigar a fundo: pesquisa na web e rotas de segundo grau. Conta nas investigações do plano.">
            <Telescope size={14} />a fundo
          </button>
          {busy
            ? <button type="button" className="kc-send" onClick={stop} aria-label="Parar"><Square size={13} fill="currentColor" /></button>
            : <button type="submit" className="kc-send" disabled={!text.trim() || !keyOk} aria-label="Enviar"><ArrowUp size={17} /></button>}
        </form>
      </section>
    </div>
  )
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Sem plano e sem chave: o caminho principal é assinar (ou entrar, pra quem já assina), tudo pelo site com
 *  login do Google, que devolve o Kith ativado pelo link kith://. A chave da Anthropic é a versão grátis, pra quem já tem. */
function GetAi({ onSaved }: { onSaved: () => void }) {
  const [ownKey, setOwnKey] = useState(false)
  if (ownKey) return <NoKey onSaved={onSaved} />
  return (
    <div className="kc-plan">
      <div className="kc-plan__head">
        <span className="kc-nokey__icon"><Sparkles size={16} /></span>
        <span className="min-w-0 flex-1">
          <b className="block text-ink">Ligue a IA do Kith</b>
          <span className="text-metal-600">Com o Kith Pro (US$10 por mês, 50 perguntas), a IA já vem pronta: sem chave, sem configurar nada. Você entra com o Google, paga e volta pra cá.</span>
        </span>
      </div>
      <div className="kc-plan__actions">
        {/* abrem no navegador: o app só navega dentro dele mesmo, e o login do Google não roda dentro do app */}
        <a className="btn btn-primary" href={`${KITH_API}/api/auth/google?plan=pro`} target="_blank" rel="noreferrer">assinar o pro</a>
        <a className="btn gap-2" href={`${KITH_API}/api/auth/google`} target="_blank" rel="noreferrer"><GoogleIcon />já assino: entrar</a>
      </div>
      <button type="button" className="kc-plan__own" onClick={() => setOwnKey(true)}>Tem uma chave da Anthropic? Use a versão grátis com ela</button>
    </div>
  )
}

/** Card da chave: abre pra colar; ao salvar, o botão faz loader -> check, o conteúdo some
 *  e o card (que fica) mostra o "tudo pronto" com o check desenhado num círculo. */
function NoKey({ onSaved }: { onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const [key, setKey] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [fading, setFading] = useState(false)
  const [done, setDone] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const router = useRouter()
  const box = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const doneRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => panel.current?.querySelector('input')?.focus(), 120)
    return () => clearTimeout(t)
  }, [open])

  // o card muda de altura suave entre o formulário e o "tudo pronto"
  useLayoutEffect(() => {
    const el = box.current, target = doneRef.current
    if (!done || !el || !target) return
    requestAnimationFrame(() => {
      el.style.transition = 'height 640ms cubic-bezier(.16,1,.3,1), border-color 150ms, box-shadow 150ms'
      el.style.height = `${target.offsetHeight + 2}px`
      setTimeout(() => { el.style.height = ''; el.style.overflow = '' }, 700)
    })
  }, [done])

  async function save() {
    if (!key.trim() || status !== 'idle') return
    setStatus('processing'); setErr(null)
    const [res] = await Promise.all([
      fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ anthropicKey: key.trim() }) }),
      sleep(700),
    ])
    const body = (await res.json().catch(() => ({}))) as { error?: string }
    if (!res.ok) { setStatus('idle'); setErr(body.error ?? 'não deu pra salvar'); return }
    setStatus('success')
    await sleep(900)
    setFading(true) // conteúdo some
    await sleep(420)
    const el = box.current
    if (el) { el.style.height = `${el.offsetHeight}px`; el.style.overflow = 'hidden' } // trava a altura atual pra animar dela
    setKey('')
    setDone(true)
    onSaved()
    router.refresh() // sidebar e configurações sabem da chave
  }

  // um card só (o mesmo elemento): a altura travada anima do formulário pro "tudo pronto"
  return (
    <div ref={box} className={`kc-nokey ${done ? 'kc-nokey--done' : ''}`} data-open={(open && !done) || undefined}>
      {done ? (
        <div ref={doneRef} className="kc-done">
          <span className="kc-done__badge" aria-hidden>
            <svg className="kc-done__check" viewBox="0 0 52 52"><path d="M16 27.5l7 7 13.5-14" /></svg>
          </span>
          <b className="text-[16px] text-ink">Tudo pronto</b>
          <span className="text-[14px] text-metal-600">O chat já usa o Claude. Pergunte o que quiser sobre sua rede.</span>
        </div>
      ) : (
        <div className="kc-nokey__content" data-fading={fading || undefined}>
          <button type="button" className="kc-nokey__head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            <span className="kc-nokey__icon"><KeyRound size={16} /></span>
            <span className="min-w-0 flex-1">
              <b className="block text-ink">Coloque sua chave da API da Anthropic</b>
              <span className="text-metal-600">O chat usa o Claude. A chave fica só no seu banco local.</span>
            </span>
            <span className="kc-nokey__cta">{open ? 'Fechar' : 'Configurar'}<ChevronDown size={14} className="kc-nokey__chev" /></span>
          </button>
          <div ref={panel} className="kc-nokey__panel" inert={!open}>
            <div className="kc-nokey__inner">
              <form className="flex gap-2 pt-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
                <KeyField value={key} onChange={setKey} placeholder="cole aqui: sk-ant-…" />
                <StatusButton className="shrink-0 self-stretch !px-5" status={status} disabled={!key.trim()} onClick={() => void save()}
                  labels={{ idle: 'Salvar', processing: 'salvando', success: 'salva' }} />
              </form>
              {err && <p className="mt-2 text-[13px] text-danger">{err}</p>}
              <p className="mt-2 text-[13px] text-metal-600">
                Crie em <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="underline">console.anthropic.com</a>. Dá pra trocar ou remover em <Link href="/settings" className="underline">Configurações</Link>.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function AssistantTurn({ parts, live }: { parts: UiPart[]; live: boolean }) {
  // ferramentas consecutivas viram um bloco de passos; texto vira bolha
  const groups: ({ kind: 'text'; text: string } | { kind: 'steps'; steps: Extract<UiPart, { kind: 'tool' }>[] })[] = []
  for (const p of parts) {
    const last = groups[groups.length - 1]
    if (p.kind === 'tool') { if (last?.kind === 'steps') last.steps.push(p); else groups.push({ kind: 'steps', steps: [p] }) }
    else if (p.text.trim()) groups.push({ kind: 'text', text: p.text })
  }
  if (!groups.length && live) return <div className="kc-typing"><span /><span /><span /></div>
  return (
    <>
      {groups.map((g, i) => g.kind === 'steps'
        ? <Steps key={i} steps={g.steps} live={live && i === groups.length - 1} />
        : <Bubble key={i} mine={false}><div className="kc-text"><Markdown text={g.text} /></div></Bubble>)}
    </>
  )
}

function Steps({ steps, live }: { steps: Extract<UiPart, { kind: 'tool' }>[]; live: boolean }) {
  const [open, setOpen] = useState(false)
  const expanded = live || open
  return (
    <div className="kc-steps">
      {!live && (
        <button type="button" className="kc-steps__head" onClick={() => setOpen((v) => !v)}>
          {steps.length === 1 ? steps[0].label : `${steps.length} passos`}
          {!open && steps.length === 1 && steps[0].detail && <span className="kc-steps__detail">· {steps[0].detail}</span>}
          <ChevronDown size={12} className="kc-steps__chev" data-open={open || undefined} />
        </button>
      )}
      {expanded && (
        <div className="kc-rail">
          {steps.map((s, i) => (
            <div key={s.id} className="kc-step" data-first={i === 0 || undefined} data-last={i === steps.length - 1 || undefined}>
              <span className="kc-step__dot">{s.done ? (s.ok ? <Check /> : <span className="text-[11px]">!</span>) : <Spinner />}</span>
              <span className={`kc-step__title${s.done ? '' : ' kc-step__title--active'}`}>{s.label}</span>
              {s.detail && <span className="kc-step__detail truncate">{s.detail}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// fora do render: com o objeto inline, cada token do streaming remontaria os links (e a foto piscaria)
const MD_COMPONENTS: Components = {
  a: ({ href, children }) => {
    const person = href?.match(/^\/contacts\/(\d+)\/?$/)
    if (person) return <PersonPill id={person[1]} href={href!}>{children}</PersonPill>
    return href?.startsWith('/')
      ? <Link href={href} className="kc-link">{children}</Link>
      : <a href={href} target="_blank" rel="noreferrer" className="kc-link">{children}</a>
  },
}

function Markdown({ text }: { text: string }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>{text}</ReactMarkdown>
}

/** Pessoa citada no chat: pill com a foto (ou iniciais) na esquerda, cabendo na altura da linha. */
function PersonPill({ id, href, children }: { id: string; href: string; children: ReactNode }) {
  return (
    <Link href={href} className="kc-person">
      <span className="map-avatar kc-person__avatar" aria-hidden>
        {initials(textOf(children))}
        {/* some até carregar: sem foto (404) fica só a inicial, sem ícone quebrado */}
        <img src={`/api/people/${id}/photo`} alt="" ref={showLoaded} onLoad={(e) => showLoaded(e.currentTarget)} />
      </span>
      {children}
    </Link>
  )
}

// a página vem do servidor: a imagem pode carregar antes do onLoad existir, então checa no ref também
function showLoaded(img: HTMLImageElement | null) {
  if (img?.complete && img.naturalWidth) img.dataset.loaded = ''
}

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ''
}

const Check = () => (
  <svg width={11} height={11} viewBox="0 0 24 24" aria-hidden><path d="M4 12.5 9 17.5 20 6.5" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" /></svg>
)

function Spinner({ size = 13 }: { size?: number }) {
  const stroke = 2
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="kc-spin" aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} strokeOpacity={0.2} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${c * 0.28} ${c * 0.72}`} />
    </svg>
  )
}
