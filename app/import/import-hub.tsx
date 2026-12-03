'use client'
import { ArrowRight, FileArchive, LogIn, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { KithMark } from '../kith-mark'
import ImportCard, { type Conn, type Last, type Source } from './import-card'

// Tela de importar: o Kith no meio e as fontes em grupos (conversas, telefone, redes, agenda e email, reuniões).
// Cada fonte tem um fio até o nó do grupo dela, e cada grupo um fio até o Kith. Fonte ativa = fio aceso com um
// degradê correndo até o Kith; desligada = fio tracejado e parado. Clicar numa fonte abre o card dela num modal.

export type HubItem = { source: Source; count: number; last: Last; conn?: Conn }
type State = 'off' | 'on' | 'warn' | 'failed' | 'soon'
type Pt = { x: number; y: number }

type Group = { key: string; label: string; color: string; heads: string[] }
/** Os grupos, nesta ordem (os primeiros à esquerda); cada um com as suas fontes de cima pra baixo. */
const GROUPS: Group[] = [
  { key: 'conversas', label: 'Conversas', color: '#25D366', heads: ['whatsapp', 'imessage', 'telegram', 'messenger'] },
  { key: 'telefone', label: 'Telefone', color: '#8E8E93', heads: ['calls', 'vcard'] },
  { key: 'redes', label: 'Redes', color: '#0A66C2', heads: ['linkedin', 'linkedin-login', 'instagram'] },
  { key: 'agenda', label: 'Agenda e email', color: '#5B8DEF', heads: ['google', 'outlook', 'maccal', 'macmail'] },
  { key: 'reunioes', label: 'Reuniões', color: '#9DB03A', heads: ['granola', 'fireflies', 'fathom'] },
]

// Coordenadas: x em unidades de uma largura de 1000 (acompanha a largura da tela); y em pixels (o palco cresce pra
// baixo com mais fontes). As fontes ficam numa coluna de cada lado, os nós dos grupos numa coluna mais pra dentro e
// o Kith no meio: os fios de uma fonte só vão até o nó do grupo dela, e os dos grupos só até o Kith. Assim nenhum fio
// cruza outro nem passa por trás de uma fonte.
const W = 1000
const COLUMN = { left: 120, right: 880 } // as fontes
const HUB = { left: 330, right: 670 } // os nós dos grupos
const ROW = 128 // pixels entre duas fontes do mesmo grupo (o rótulo de uma não encosta na de baixo)
const GAP = 36 // pixels a mais entre um grupo e o seguinte
// o ícone do Kith (72 unidades de largura, centrado em center): os fios entram no meio do lado esquerdo e do direito
const HALF = 36

/** Fontes que são uma só com duas entradas (o LinkedIn por arquivo e por login): os fios delas se juntam antes do grupo. */
const PAIRS: [string, string][] = [['linkedin', 'linkedin-login']]
const JOIN = { left: 250, right: 750 } // x da junção de um par (longe o bastante dos rótulos, mesmo em janela estreita)
const PAIR_GAP = 16 // pixels a mais depois de um par, pra ele respirar

type Junction = { heads: [string, string]; at: Pt }
type Placed = { group: Group; heads: string[]; hub: Pt; junctions: Junction[] }
type Layout = { H: number; pos: Record<string, Pt>; center: Pt; groups: Placed[] }

/** As fontes de um grupo em blocos: uma fonte sozinha ou um par que se junta. */
const slotsOf = (heads: string[]) => {
  const slots: string[][] = []
  for (const k of heads) {
    const pair = PAIRS.find(([a, b]) => k === a && heads.includes(b))
    if (pair) slots.push([...pair])
    else if (!PAIRS.some(([a, b]) => k === b && heads.includes(a))) slots.push([k])
  }
  return slots
}
/** Altura de uma pilha de grupos (do centro da primeira fonte ao da última). */
const groupHeight = (heads: string[]) => slotsOf(heads).reduce((h, slot, i) => h + (slot.length - 1) * ROW + (i ? ROW + (slotsOf(heads)[i - 1].length > 1 ? PAIR_GAP : 0) : 0), 0)
const stackHeight = (gs: { heads: string[] }[]) => gs.reduce((h, g, i) => h + groupHeight(g.heads) + (i ? ROW + GAP : 0), 0)

function layout(present: (k: string) => boolean): Layout {
  const groups = GROUPS.map((group) => ({ group, heads: group.heads.filter(present) })).filter((g) => g.heads.length)
  // reparte os grupos entre os dois lados com a altura mais parecida (cada lado mantém a ordem de GROUPS; no
  // empate, fica a divisão em que o primeiro grupo vai pra esquerda)
  let sides: (typeof groups)[] = [groups, []], best = Infinity
  for (let mask = 0; mask < 1 << groups.length; mask++) {
    if (!(mask & 1) && groups.length > 1) continue
    const left = groups.filter((_, i) => mask & (1 << i)), right = groups.filter((_, i) => !(mask & (1 << i)))
    const d = Math.abs(stackHeight(left) - stackHeight(right))
    if (d < best) { best = d; sides = [left, right] }
  }
  // folga em cima (o brilho do ícone) e embaixo (o rótulo da última fonte fica pendurado)
  const tallest = Math.max(...sides.map(stackHeight))
  const center = { x: 500, y: 64 + Math.max(tallest, 240) / 2 }
  const H = center.y + Math.max(tallest, 240) / 2 + 110
  const pos: Record<string, Pt> = {}
  const placed: Placed[] = []
  sides.forEach((side, s) => {
    const x = s === 0 ? COLUMN.left : COLUMN.right
    let y = center.y - stackHeight(side) / 2
    side.forEach((g, i) => {
      if (i) y += ROW + GAP
      const anchors: number[] = [] // onde cada bloco encosta no fio do grupo: a fonte, ou a junção do par
      const junctions: Junction[] = []
      slotsOf(g.heads).forEach((slot, j, all) => {
        if (j) y += ROW + (all[j - 1].length > 1 ? PAIR_GAP : 0)
        if (slot.length === 1) { pos[slot[0]] = { x, y }; anchors.push(y); return }
        pos[slot[0]] = { x, y }
        pos[slot[1]] = { x, y: y + ROW }
        const at = { x: s === 0 ? JOIN.left : JOIN.right, y: y + ROW / 2 }
        junctions.push({ heads: [slot[0], slot[1]], at })
        anchors.push(at.y)
        y += ROW
      })
      const hub = { x: s === 0 ? HUB.left : HUB.right, y: anchors.reduce((a, b) => a + b, 0) / anchors.length }
      placed.push({ ...g, hub, junctions })
    })
  })
  return { H, pos, center, groups: placed }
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
/** Fio de uma fonte até o nó do grupo (ou do grupo até o Kith): um S com os dois pontos de controle no meio do caminho. */
function route(a: Pt, b: Pt): Route {
  const mx = (a.x + b.x) / 2
  return pathOf(a, { x: mx, y: a.y }, { x: mx, y: b.y }, b)
}
function Wire({ id, from, to, color, toColor = 'var(--color-signal)', state }: { id: string; from: Pt; to: Pt; color: string; toColor?: string; state: State }) {
  const on = lit(state)
  const { d, length } = route(from, to)
  return (
    <g className="kh-wire" data-on={on || undefined}>
      <defs>
        <linearGradient id={`kh-g-${id}`} gradientUnits="userSpaceOnUse" x1={from.x} y1={from.y} x2={to.x} y2={to.y}>
          <stop offset="0" stopColor={color} />
          <stop offset="1" stopColor={toColor} />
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

/** A próxima fonte que mais acrescenta, nesta ordem, e o que ela traz. */
const NEXT: [string, string][] = [
  ['whatsapp', 'É o que mais mostra quem você conhece de verdade.'],
  ['linkedin', 'Traz onde cada pessoa trabalha, e quem pode te apresentar numa empresa.'],
  ['imessage', 'As conversas do iPhone entram na hora.'],
  ['maccal', 'Reunião conta como encontro: quem você vê de verdade sobe na proximidade.'],
  ['google', 'Agenda, contatos e quem troca email com você.'],
  ['outlook', 'Reuniões e emails do trabalho.'],
  ['macmail', 'Quem troca email com você, de todas as contas do Mail.'],
  ['vcard', 'Os nomes da sua agenda juntam a mesma pessoa entre as fontes.'],
  ['calls', 'Ligação atendida conta como encontro.'],
  ['instagram', 'Quem você segue e com quem conversa no direct.'],
  ['granola', 'Quem estava em cada reunião, e o resumo no chat.'],
  ['fireflies', 'Quem estava em cada reunião, e o resumo no chat.'],
  ['fathom', 'Quem estava em cada reunião, e o resumo no chat.'],
  ['telegram', 'Mais conversas, com o telefone de cada um.'],
  ['messenger', 'As conversas do Facebook.'],
]

/** Topo do hub: quantas fontes estão ligadas, quanta gente o cruzamento já confirmou e a próxima fonte a ligar. */
function Overview({ items, cross, onOpen }: { items: HubItem[]; cross: number; onOpen: (key: string) => void }) {
  const on = (i: HubItem) => lit(stateOf(i.last))
  const ordered = GROUPS.flatMap((g) => g.heads).map((k) => items.find((i) => i.source.key === k)).filter((i): i is HubItem => !!i)
  const connected = ordered.filter(on).length
  const next = NEXT.map(([k, why]) => ({ item: items.find((i) => i.source.key === k), why })).find((n) => n.item && !on(n.item))
  return (
    <div className="ki-overview">
      <div className="ki-stat">
        <div className="ki-stat__num">{connected}<small> de {ordered.length}</small></div>
        <div className="ki-stat__label">fontes ligadas</div>
        {/* um pedaço por fonte, aceso na cor dela quando está ligada */}
        <div className="ki-meter" aria-hidden>
          {ordered.map((i) => <span key={i.source.key} data-on={on(i) || undefined} style={{ ['--brand' as string]: i.source.brand }} title={i.source.label} />)}
        </div>
      </div>
      <div className="ki-stat">
        <div className="ki-stat__num">{cross.toLocaleString('pt-BR')}</div>
        <div className="ki-stat__label">pessoas confirmadas em mais de uma fonte</div>
        <p className="ki-stat__hint">Cada fonte nova cruza com as outras e deixa a rede mais certa.</p>
      </div>
      {next?.item ? (
        <button type="button" className="ki-next" onClick={() => onOpen(next.item!.source.key)} style={{ ['--brand' as string]: next.item.source.brand }}>
          <span className="ki-next__eyebrow">próxima fonte</span>
          <span className="ki-next__row">
            <span className="ki-logo"><img src={`/logos/${next.item.source.logo}`} alt="" /></span>
            <span className="ki-next__text"><b>{next.item.source.label}</b><span>{next.why}</span></span>
            <ArrowRight size={16} className="ki-next__arrow" />
          </span>
        </button>
      ) : (
        <div className="ki-stat"><div className="ki-stat__num">tudo ligado</div><p className="ki-stat__hint">Todas as fontes estão conectadas. Reimporte de vez em quando pra trazer o que é novo.</p></div>
      )}
    </div>
  )
}

export default function ImportHub({ items, cross }: { items: HubItem[]; cross: number }) {
  const by = Object.fromEntries(items.map((i) => [i.source.key, i])) as Record<string, HubItem>
  const [selected, setSelected] = useState<string | null>(null)
  // arquivo solto fora de um card: não deixa o navegador (ou o app) "abrir" o arquivo no lugar da página
  useEffect(() => {
    const guard = (e: DragEvent) => { if (!(e.target as Element | null)?.closest?.('.ki-card')) e.preventDefault() }
    window.addEventListener('dragover', guard); window.addEventListener('drop', guard)
    return () => { window.removeEventListener('dragover', guard); window.removeEventListener('drop', guard) }
  }, [])

  const present = (k: string) => !!by[k] || (k === 'linkedin-login' && !!by.linkedin)
  const { H, pos, center, groups } = layout(present)
  const heads = groups.flatMap((g) => g.heads).filter((k) => by[k]) // as fontes de verdade (sem o login do LinkedIn)
  const stateFor = (k: string): State => (k === 'linkedin-login' ? 'soon' : stateOf(by[k]?.last ?? null))
  const subFor = (k: string) => {
    const st = stateFor(k)
    if (st === 'soon') return 'em breve'
    const it = by[k]
    return lit(st) && it ? `${compact.format(it.count)} contatos` : STATE_LABEL[st]
  }
  const connected = heads.filter((k) => lit(stateFor(k))).length
  const brandOf = (k: string) => by[k]?.source.brand ?? by.linkedin?.source.brand ?? '#888'
  const BADGE: Record<string, React.ReactNode> = { linkedin: <FileArchive size={11} strokeWidth={2.4} />, 'linkedin-login': <LogIn size={11} strokeWidth={2.4} /> }
  const LABEL: Record<string, string> = { linkedin: 'LinkedIn · arquivo', 'linkedin-login': 'LinkedIn · login' }

  return (
    <div className="kh">
      <Overview items={items} cross={cross} onOpen={setSelected} />
      <div className="kh-stage" style={{ height: H }}>
        <svg className="kh-wires" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
          {groups.map((g) => {
            const on = g.heads.some((k) => lit(stateFor(k)))
            return (
              <g key={g.group.key}>
                {/* cada fonte até o nó do grupo, e o grupo até o Kith (aceso se qualquer fonte do grupo estiver) */}
                {g.heads.map((k) => {
                  const j = g.junctions.find((x) => x.heads.includes(k))
                  return <Wire key={k} id={k} from={pos[k]} to={j ? j.at : g.hub} color={brandOf(k)} toColor={j ? brandOf(k) : g.group.color} state={stateFor(k)} />
                })}
                {/* o par (LinkedIn por arquivo e por login) é uma fonte só: um fio sai da junção pro grupo */}
                {g.junctions.map((j) => (
                  <Wire key={j.heads[0]} id={`j-${j.heads[0]}`} from={j.at} to={g.hub} color={brandOf(j.heads[0])} toColor={g.group.color} state={j.heads.some((k) => lit(stateFor(k))) ? 'on' : 'off'} />
                ))}
                <Wire id={`g-${g.group.key}`} from={g.hub} to={entryOf(g.hub, center)} color={g.group.color} state={on ? 'on' : 'off'} />
              </g>
            )
          })}
        </svg>

        {/* a junção de cada par: um ponto redondo (fora do SVG, que estica na horizontal) */}
        {groups.flatMap((g) => g.junctions).map((j) => (
          <span key={j.heads[0]} className="kh-junction" data-on={j.heads.some((k) => lit(stateFor(k))) || undefined}
            style={{ left: `${(j.at.x / W) * 100}%`, top: `${j.at.y}px`, ['--brand' as string]: brandOf(j.heads[0]) }} />
        ))}

        {/* o nó de cada grupo: o nome e quantas fontes dele estão ligadas (fora do SVG, pra não esticar) */}
        {groups.map((g) => {
          const real = g.heads.filter((k) => by[k])
          const on = real.filter((k) => lit(stateFor(k))).length
          return (
            <span key={g.group.key} className="kh-hub" data-on={on > 0 || undefined}
              style={{ left: `${(g.hub.x / W) * 100}%`, top: `${g.hub.y}px`, ['--brand' as string]: g.group.color }}>
              <span className="kh-hub__dot" />
              <span className="kh-hub__label">{g.group.label}</span>
              <span className="kh-hub__count">{on}/{real.length}</span>
            </span>
          )
        })}

        {/* o ícone fica exatamente em center (o rótulo vai pendurado embaixo, fora da conta do centro) */}
        <div className="kh-center" data-on={connected > 0 || undefined}
          style={{ left: `${(center.x / W) * 100}%`, top: `${center.y}px`, width: `${((HALF * 2) / W) * 100}%` }}>
          <span className="kh-center__tile"><KithMark size={32} /></span>
          <span className="kh-center__caption">
            <span className="kh-center__label">Kith</span>
          </span>
        </div>

        {groups.flatMap((g) => g.heads).map((k) => (
          <Node key={k} id={k} at={pos[k]} item={by[k]} logo={by[k]?.source.logo ?? by.linkedin!.source.logo} label={LABEL[k] ?? by[k]!.source.label}
            sub={subFor(k)} state={stateFor(k)} brand={brandOf(k)} badge={BADGE[k]} selected={selected === k} onSelect={setSelected} />
        ))}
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
