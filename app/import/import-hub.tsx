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

const W = 1000, H = 580
const CENTER: Pt = { x: 500, y: 290 }
const JUNCTION: Pt = { x: 735, y: 140 } // onde os dois fios do LinkedIn viram um
// o ícone do Kith (72×72 unidades, centrado em CENTER): os fios entram no meio do lado esquerdo e do direito
const HALF = 36
const IN_L: Pt = { x: CENTER.x - HALF, y: CENTER.y }
const IN_R: Pt = { x: CENTER.x + HALF, y: CENTER.y }
const entry = (p: Pt) => (p.x < CENTER.x ? IN_L : IN_R)
// posição de cada cabeça (unidades do viewBox 1000×580)
const POS: Record<string, Pt> = {
  whatsapp: { x: 130, y: 90 },
  instagram: { x: 130, y: 290 },
  vcard: { x: 130, y: 490 },
  linkedin: { x: 870, y: 70 },
  'linkedin-login': { x: 870, y: 205 },
  google: { x: 870, y: 340 },
  granola: { x: 870, y: 475 },
}

const stateOf = (last: Last): State => (!last ? 'off' : last.status === 'ok' ? 'on' : last.status === 'failed' ? 'failed' : 'warn')
const lit = (s: State) => s === 'on' || s === 'warn'
const curve = (a: Pt, b: Pt) => { const mx = (a.x + b.x) / 2; return `M${a.x} ${a.y} C${mx} ${a.y} ${mx} ${b.y} ${b.x} ${b.y}` }

// ── fluxo (portado do joinlet: apps/web/src/diagram/edges/flowPulse.ts) ──────────────────────────
// Cada pulso é um cometa: traços cada vez mais curtos que terminam na mesma ponta, cada um fraco, então
// perto da ponta a luz soma e a cauda some. Todos andam na mesma velocidade e saem no mesmo ritmo em
// todos os fios. Uma animação de CSS por traço (kh-pulse no import.css): nada de trabalho por quadro.
const PULSE_SPEED = 120 // unidades do viewBox por segundo, em todo fio
const PULSE_PERIOD = 1.6 // um pulso sai a cada tantos segundos
const PULSE_BAR = 18 // tamanho da "cabeça"
const PULSE_TRAIL = 2.5 // a cauda tem tantas vezes a cabeça
const PULSE_LAYERS = 5 // traços que formam o degradê da cauda
/** Comprimento da curva usada por `curve` (cúbica com controles no meio), por amostragem. */
function curveLength(a: Pt, b: Pt, steps = 48) {
  const mx = (a.x + b.x) / 2
  const at = (t: number, p0: number, p1: number, p2: number, p3: number) => { const u = 1 - t; return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3 }
  let len = 0, px = a.x, py = a.y
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, x = at(t, a.x, mx, mx, b.x), y = at(t, a.y, a.y, b.y, b.y)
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

function Wire({ id, d, from, to, color, state }: { id: string; d: string; from: Pt; to: Pt; color: string; state: State }) {
  const on = lit(state)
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
      {on && <g className="kh-pulses">{pulses(curveLength(from, to)).map((p, i) => (
        <path key={i} d={d} className="kh-pulse" stroke={`url(#kh-g-${id})`} strokeDasharray={p.dasharray}
          style={{ strokeOpacity: p.opacity, ['--from' as string]: `${p.from}px`, ['--to' as string]: `${p.to}px`, ['--dur' as string]: `${p.dur}s`, ['--delay' as string]: `-${p.delay}s` }} />
      ))}</g>}
    </g>
  )
}

function Node({ id, item, logo, label, sub, state, brand, badge, selected, onSelect }: {
  id: string; item?: HubItem; logo: string; label: string; sub: string; state: State; brand: string
  badge?: React.ReactNode; selected: boolean; onSelect: (id: string) => void
}) {
  const p = POS[id]
  return (
    <button type="button" className="kh-node" data-state={state} data-selected={selected || undefined} aria-pressed={selected}
      style={{ left: `${(p.x / W) * 100}%`, top: `${(p.y / H) * 100}%`, ['--brand' as string]: brand }}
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

  const heads = ['whatsapp', 'instagram', 'vcard', 'linkedin', 'google', 'granola'].filter((k) => by[k])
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
      <div className="kh-stage">
        <svg className="kh-wires" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
          {heads.filter((k) => k !== 'linkedin').map((k) => (
            <Wire key={k} id={k} d={curve(POS[k], entry(POS[k]))} from={POS[k]} to={entry(POS[k])} color={by[k].source.brand} state={stateFor(k)} />
          ))}
          {by.linkedin && <>
            <Wire id="li-zip" d={curve(POS.linkedin, JUNCTION)} from={POS.linkedin} to={JUNCTION} color={by.linkedin.source.brand} state={stateFor('linkedin')} />
            <Wire id="li-login" d={curve(POS['linkedin-login'], JUNCTION)} from={POS['linkedin-login']} to={JUNCTION} color={by.linkedin.source.brand} state="soon" />
            <Wire id="li-main" d={curve(JUNCTION, IN_R)} from={JUNCTION} to={IN_R} color={by.linkedin.source.brand} state={linkedinState} />
            <circle className="kh-junction" data-on={lit(linkedinState) || undefined} cx={JUNCTION.x} cy={JUNCTION.y} r={5} style={{ ['--brand' as string]: by.linkedin.source.brand }} />
          </>}
        </svg>

        {/* o ícone fica exatamente em CENTER (o rótulo vai pendurado embaixo, fora da conta do centro) */}
        <div className="kh-center" data-on={connected > 0 || undefined}
          style={{ left: `${(CENTER.x / W) * 100}%`, top: `${(CENTER.y / H) * 100}%`, width: `${((HALF * 2) / W) * 100}%` }}>
          <span className="kh-center__tile"><KithMark size={32} /></span>
          <span className="kh-center__caption">
            <span className="kh-center__label">Kith</span>
            <span className="kh-center__sub">{connected} de {heads.length} fontes ligadas</span>
          </span>
        </div>

        {heads.filter((k) => k !== 'linkedin').map((k) => (
          <Node key={k} id={k} item={by[k]} logo={by[k].source.logo} label={by[k].source.label} sub={subFor(k)} state={stateFor(k)}
            brand={by[k].source.brand} selected={selected === k} onSelect={setSelected} />
        ))}
        {by.linkedin && <>
          <Node id="linkedin" item={by.linkedin} logo={by.linkedin.source.logo} label="LinkedIn · arquivo" sub={subFor('linkedin')} state={stateFor('linkedin')}
            brand={by.linkedin.source.brand} badge={<FileArchive size={11} strokeWidth={2.4} />} selected={selected === 'linkedin'} onSelect={setSelected} />
          <Node id="linkedin-login" logo={by.linkedin.source.logo} label="LinkedIn · login" sub={subFor('linkedin-login')} state="soon"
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
