'use client'
import { FileArchive, LogIn, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { KithMark } from '../kith-mark'
import ImportCard, { type Conn, type Last, type Source } from './import-card'

// Tela de importar: o Kith no meio e um fio até cada fonte. Fonte ativa = fio aceso com um degradê
// correndo da fonte até o Kith; desligada = fio tracejado e parado. O LinkedIn tem duas "cabeças"
// (arquivo exportado e login no app) cujos fios se juntam num só antes de chegar no Kith.
// Clicar numa fonte abre o card dela num modal.

export type HubItem = { source: Source; count: number; last: Last; conn?: Conn }
type State = 'off' | 'on' | 'warn' | 'failed' | 'soon'
type Pt = { x: number; y: number }

// Coordenadas: x em unidades de uma largura de 1000 (acompanha a largura da tela); y em pixels. O espaço vertical é
// fixo em pixels, então com mais fontes o palco cresce pra baixo e nada se sobrepõe.
const W = 1000
/** Ordem das cabeças: conversas primeiro, depois trabalho (email, agenda, reuniões). A primeira metade vai pra
 *  esquerda e a segunda pra direita, então os dois lados ficam com o mesmo tanto. */
const ORDER = ['whatsapp', 'imessage', 'instagram', 'telegram', 'messenger', 'calls', 'vcard', 'google', 'macmail', 'maccal', 'outlook', 'linkedin', 'linkedin-login', 'granola', 'fireflies', 'fathom']
// uma coluna em arco de cada lado: as cabeças do meio recuam (ARC) e as das pontas vêm pra frente, então duas
// vizinhas nunca ficam alinhadas e o fio de cada uma sai sempre do lado de dentro da vizinha. Com o mesmo formato
// de curva em todos, os fios só se encontram no Kith: nenhum cruza outro nem passa por trás de uma cabeça
// (conferido em larguras de 700 a 1400px, com até 8 cabeças por lado)
const COLUMN = { left: 150, right: 850 }
const ARC = 70 // quanto a cabeça do meio da coluna recua (unidades da largura de 1000)
const ROW = 124 // pixels entre duas cabeças vizinhas
// o ícone do Kith (72 unidades de largura, centrado em center): os fios entram no meio do lado esquerdo e do direito
const HALF = 36

/** Divide ao meio; o par do LinkedIn (arquivo + login) fica sempre do mesmo lado. */
function split(keys: string[]): [string[], string[]] {
  let cut = Math.ceil(keys.length / 2)
  if (keys[cut - 1] === 'linkedin' && keys[cut] === 'linkedin-login') cut -= 1
  return [keys.slice(0, cut), keys.slice(cut)]
}

type Layout = { H: number; pos: Record<string, Pt>; center: Pt; junction: Pt; liMain: Route | null }
function layout(keys: string[]): Layout {
  const [left, right] = split(keys)
  const rows = Math.max(left.length, right.length, 3)
  const H = Math.max(470, (rows - 1) * ROW + 190)
  const center = { x: 500, y: H / 2 - 16 } // um pouco pra cima: os rótulos ficam pendurados embaixo
  const pos: Record<string, Pt> = {}
  const place = (col: string[], x: number) => {
    const half = ((col.length - 1) * ROW) / 2
    col.forEach((k, i) => {
      const y = center.y - half + i * ROW
      const f = half ? (y - center.y) / half : 0 // -1 em cima, 0 no meio, 1 embaixo
      const back = ARC * (1 - f * f)
      pos[k] = { x: x < center.x ? x - back : x + back, y }
    })
  }
  place(left, COLUMN.left)
  place(right, COLUMN.right)
  // onde os dois fios do LinkedIn viram um: em cima do S que sairia do meio do par, entre a coluna e o Kith
  const li = pos.linkedin, login = pos['linkedin-login']
  if (!li || !login) return { H, pos, center, junction: center, liMain: null }
  const mid = { x: (li.x + login.x) / 2, y: (li.y + login.y) / 2 }
  const { start, path } = tailOf(mid, entryOf(mid, center), li.x > center.x ? 735 : 265)
  return { H, pos, center, junction: start, liMain: path }
}
const entryOf = (p: Pt, c: Pt): Pt => ({ x: p.x < c.x ? c.x - HALF : c.x + HALF, y: c.y })

const stateOf = (last: Last): State => (!last ? 'off' : last.status === 'ok' ? 'on' : last.status === 'failed' ? 'failed' : 'warn')
const lit = (s: State) => s === 'on' || s === 'warn'

// ── fluxo (portado do joinlet: apps/web/src/diagram/edges/flowPulse.ts) ──────────────────────────
// Cada pulso é um cometa: traços cada vez mais curtos que terminam na mesma ponta, cada um fraco, então
// perto da ponta a luz soma e a cauda some. Todos andam na mesma velocidade e saem no mesmo ritmo em
// todos os fios. Uma animação de CSS por traço (kh-pulse no import.css): nada de trabalho por quadro.
const PULSE_SPEED = 120 // unidades do viewBox por segundo, em todo fio
const PULSE_PERIOD = 1.6 // um pulso sai a cada tantos segundos
const PULSE_BAR = 18 // tamanho da "cabeça"
const PULSE_TRAIL = 2.5 // a cauda tem tantas vezes a cabeça
const PULSE_LAYERS = 5 // traços que formam o degradê da cauda
/** Comprimento de uma cúbica, por amostragem (os pulsos andam na mesma velocidade em todo fio). */
function cubicLength(a: Pt, c1: Pt, c2: Pt, b: Pt, steps = 48) {
  const at = (t: number, p0: number, p1: number, p2: number, p3: number) => { const u = 1 - t; return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3 }
  let len = 0, px = a.x, py = a.y
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, x = at(t, a.x, c1.x, c2.x, b.x), y = at(t, a.y, c1.y, c2.y, b.y)
    len += Math.hypot(x - px, y - py); px = x; py = y
  }
  return len
}
type Pulse = { dasharray: string; from: number; to: number; opacity: number; dur: number; delay: number }
function pulses(length: number): Pulse[] {
  const r2 = (n: number) => Math.round(n * 100) / 100
  const trail = Math.min(PULSE_BAR * PULSE_TRAIL, r2(length / 2))
  const count = Math.max(1, Math.ceil((length + trail) / PULSE_SPEED / PULSE_PERIOD - 1e-9))
  const cycle = r2(count * PULSE_PERIOD)
  const distance = r2(PULSE_SPEED * cycle)
  const opacity = Math.round((1 - Math.pow(0.1, 1 / PULSE_LAYERS)) * 1000) / 1000
  const layers = Array.from({ length: PULSE_LAYERS }, (_, i) => {
    const dash = r2((trail * (PULSE_LAYERS - i)) / PULSE_LAYERS)
    return { dasharray: `${dash} ${r2(distance + length)}`, from: dash, to: r2(dash - distance), opacity }
  })
  return Array.from({ length: count }, (_, k) => r2(k * PULSE_PERIOD)).flatMap((delay) => layers.map((l) => ({ ...l, dur: cycle, delay })))
}
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
const STATE_LABEL: Record<State, string> = { off: 'desligado', on: 'ativo', warn: 'com erros', failed: 'falhou', soon: 'em breve' }

type Route = { d: string; length: number }
const pathOf = (a: Pt, c1: Pt, c2: Pt, b: Pt): Route => ({ d: `M${a.x} ${a.y} C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${b.x} ${b.y}`, length: cubicLength(a, c1, c2, b) })
/** Fio de uma cabeça até o Kith (ou até a junção do LinkedIn): um S com os dois pontos de controle no meio do caminho. */
function route(a: Pt, b: Pt): Route {
  const mx = (a.x + b.x) / 2
  return pathOf(a, { x: mx, y: a.y }, { x: mx, y: b.y }, b)
}
/**
 * Da junção do LinkedIn até o Kith: o pedaço final do S que sairia do meio do par (a), a partir do x da junção.
 * Assim esse fio é da mesma família dos outros e não cruza nenhum (um S próprio, mais curto, cruzaria).
 */
function tailOf(a: Pt, b: Pt, x: number): { start: Pt; path: Route } {
  const mx = (a.x + b.x) / 2
  const c1 = { x: mx, y: a.y }, c2 = { x: mx, y: b.y }
  // t em que a curva passa nesse x (busca binária: x anda sempre no mesmo sentido)
  const xAt = (t: number) => { const u = 1 - t; return u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x }
  let lo = 0, hi = 1
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if ((xAt(m) - x) * (b.x - a.x) < 0) lo = m; else hi = m }
  // de Casteljau: o pedaço de t até 1 é outra cúbica
  const t = lo, lerp = (p: Pt, q: Pt): Pt => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t })
  const p01 = lerp(a, c1), p12 = lerp(c1, c2), p23 = lerp(c2, b)
  const q1 = lerp(p01, p12), q2 = lerp(p12, p23)
  const start = lerp(q1, q2)
  return { start, path: pathOf(start, q2, p23, b) }
}

function Wire({ id, from, to, color, state, path }: { id: string; from: Pt; to: Pt; color: string; state: State; path?: Route }) {
  const on = lit(state)
  const { d, length } = path ?? route(from, to)
  return (
    <g className="kh-wire" data-on={on || undefined}>
      <defs>
        <linearGradient id={`kh-g-${id}`} gradientUnits="userSpaceOnUse" x1={from.x} y1={from.y} x2={to.x} y2={to.y}>
          <stop offset="0" stopColor={color} />
          <stop offset="1" stopColor="var(--color-signal)" />
        </linearGradient>
      </defs>
      {/* trilho: tracejado e apagado quando desligado; aceso (fraco) quando ativo */}
      <path d={d} className="kh-wire__rail" style={on ? { stroke: `url(#kh-g-${id})` } : undefined} />
      {/* o fluxo: cometas com o degradê correndo da fonte até o Kith */}
      {on && <g className="kh-pulses">{pulses(length).map((p, i) => (
        <path key={i} d={d} className="kh-pulse" stroke={`url(#kh-g-${id})`} strokeDasharray={p.dasharray}
          style={{ strokeOpacity: p.opacity, ['--from' as string]: `${p.from}px`, ['--to' as string]: `${p.to}px`, ['--dur' as string]: `${p.dur}s`, ['--delay' as string]: `-${p.delay}s` }} />
      ))}</g>}
    </g>
  )
}

function Node({ id, at, item, logo, label, sub, state, brand, badge, selected, onSelect }: {
  id: string; at: Pt; item?: HubItem; logo: string; label: string; sub: string; state: State; brand: string
  badge?: React.ReactNode; selected: boolean; onSelect: (id: string) => void
}) {
  return (
    <button type="button" className="kh-node" data-state={state} data-selected={selected || undefined} aria-pressed={selected}
      style={{ left: `${(at.x / W) * 100}%`, top: `${at.y}px`, ['--brand' as string]: brand }}
      onClick={() => onSelect(id)} title={item?.source.hint}>
      <span className="kh-node__tile">
        <img src={`/logos/${logo}`} alt="" />
        {badge && <span className="kh-node__badge">{badge}</span>}
      </span>
      <span className="kh-node__label">{label}</span>
      <span className="kh-node__sub" suppressHydrationWarning>{sub}</span>
    </button>
  )
}

export default function ImportHub({ items }: { items: HubItem[] }) {
  const by = Object.fromEntries(items.map((i) => [i.source.key, i])) as Record<string, HubItem>
  const [selected, setSelected] = useState<string | null>(null)
  // arquivo solto fora de um card: não deixa o navegador (ou o app) "abrir" o arquivo no lugar da página
  useEffect(() => {
    const guard = (e: DragEvent) => { if (!(e.target as Element | null)?.closest?.('.ki-card')) e.preventDefault() }
    window.addEventListener('dragover', guard); window.addEventListener('drop', guard)
    return () => { window.removeEventListener('dragover', guard); window.removeEventListener('drop', guard) }
  }, [])

  const heads = ORDER.filter((k) => by[k])
  const { H, pos, center, junction, liMain } = layout(ORDER.filter((k) => by[k] || (k === 'linkedin-login' && by.linkedin)))
  const stateFor = (k: string): State => (k === 'linkedin-login' ? 'soon' : stateOf(by[k]?.last ?? null))
  const subFor = (k: string) => {
    const st = stateFor(k)
    if (st === 'soon') return 'em breve'
    const it = by[k]
    return lit(st) && it ? `${compact.format(it.count)} contatos` : STATE_LABEL[st]
  }
  const linkedinState: State = lit(stateFor('linkedin')) ? 'on' : 'off' // o fio comum acende se qualquer cabeça estiver ativa
  const connected = heads.filter((k) => lit(stateFor(k))).length

  return (
    <div className="kh">
      <div className="kh-stage" style={{ height: H }}>
        <svg className="kh-wires" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
          {heads.filter((k) => k !== 'linkedin').map((k) => (
            <Wire key={k} id={k} from={pos[k]} to={entryOf(pos[k], center)} color={by[k].source.brand} state={stateFor(k)} />
          ))}
          {by.linkedin && <>
            <Wire id="li-zip" from={pos.linkedin} to={junction} color={by.linkedin.source.brand} state={stateFor('linkedin')} />
            <Wire id="li-login" from={pos['linkedin-login']} to={junction} color={by.linkedin.source.brand} state="soon" />
            <Wire id="li-main" from={junction} to={entryOf(junction, center)} path={liMain ?? undefined} color={by.linkedin.source.brand} state={linkedinState} />
          </>}
        </svg>
        {/* a junção do LinkedIn fica fora do SVG (que estica na horizontal): um ponto redondo em qualquer largura */}
        {by.linkedin && <span className="kh-junction" data-on={lit(linkedinState) || undefined}
          style={{ left: `${(junction.x / W) * 100}%`, top: `${junction.y}px`, ['--brand' as string]: by.linkedin.source.brand }} />}

        {/* o ícone fica exatamente em center (o rótulo vai pendurado embaixo, fora da conta do centro) */}
        <div className="kh-center" data-on={connected > 0 || undefined}
          style={{ left: `${(center.x / W) * 100}%`, top: `${center.y}px`, width: `${((HALF * 2) / W) * 100}%` }}>
          <span className="kh-center__tile"><KithMark size={32} /></span>
          <span className="kh-center__caption">
            <span className="kh-center__label">Kith</span>
            <span className="kh-center__sub">{connected} de {heads.length} fontes ligadas</span>
          </span>
        </div>

        {heads.filter((k) => k !== 'linkedin').map((k) => (
          <Node key={k} id={k} at={pos[k]} item={by[k]} logo={by[k].source.logo} label={by[k].source.label} sub={subFor(k)} state={stateFor(k)}
            brand={by[k].source.brand} selected={selected === k} onSelect={setSelected} />
        ))}
        {by.linkedin && <>
          <Node id="linkedin" at={pos.linkedin} item={by.linkedin} logo={by.linkedin.source.logo} label="LinkedIn · arquivo" sub={subFor('linkedin')} state={stateFor('linkedin')}
            brand={by.linkedin.source.brand} badge={<FileArchive size={11} strokeWidth={2.4} />} selected={selected === 'linkedin'} onSelect={setSelected} />
          <Node id="linkedin-login" at={pos['linkedin-login']} logo={by.linkedin.source.logo} label="LinkedIn · login" sub={subFor('linkedin-login')} state="soon"
            brand={by.linkedin.source.brand} badge={<LogIn size={11} strokeWidth={2.4} />} selected={selected === 'linkedin-login'} onSelect={setSelected} />
        </>}
      </div>

      {selected && (
        <Modal label={selected === 'linkedin-login' ? 'LinkedIn · login' : by[selected]?.source.label ?? ''} onClose={() => setSelected(null)}>
          {selected === 'linkedin-login' ? (
            <div className="ki-card" data-state="off" style={{ ['--brand' as string]: by.linkedin?.source.brand }}>
              <div className="ki-head">
                <span className="ki-logo"><img src="/logos/linkedin.svg" alt="" /></span>
                <div className="min-w-0 flex-1">
                  <div className="ki-name">LinkedIn · login</div>
                  <div className="ki-sub">em breve</div>
                </div>
                <span className="ki-status"><span className="ki-dot" />em breve</span>
              </div>
              <div className="ki-config">
                <p>Você entra no LinkedIn por uma janela do app e o Kith lê a sua lista de conexões: traz na hora onde cada pessoa trabalha e o cargo.
                  É a segunda forma de conectar o LinkedIn, junto com o arquivo exportado (que traz as mensagens e o seu perfil).</p>
              </div>
              <div className="ki-actions"><button type="button" className="btn btn-primary gap-2" disabled>entrar no LinkedIn</button></div>
            </div>
          ) : by[selected] ? (
            <ImportCard key={selected} source={by[selected].source} count={by[selected].count} last={by[selected].last} conn={by[selected].conn} />
          ) : null}
        </Modal>
      )}
    </div>
  )
}

/** Modal da fonte: fecha com Esc, clique fora ou no X, e devolve o foco pra quem abriu. */
function Modal({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const close = useRef(onClose) // estável: o efeito roda só ao abrir e ao fechar, não a cada atualização do card
  close.current = onClose
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    box.current?.focus()
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('keydown', esc); opener?.focus() }
  }, [])
  return createPortal(
    <div className="kh-modal" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={box} className="kh-modal__box" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
        <button type="button" className="kh-modal__close" onClick={onClose} aria-label="Fechar"><X size={16} /></button>
        {children}
      </div>
    </div>,
    document.body,
  )
}
