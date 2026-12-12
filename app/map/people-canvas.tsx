'use client'
// Modo Pessoas: todo mundo num <canvas> só (sem um elemento por pessoa).
//  - posições vêm prontas do servidor (lib/people-layout.ts)
//  - desenha só o que está na tela e só quando algo muda (um frame por mudança)
//  - nível de detalhe: longe = pontos; médio = bolinhas com foto; perto = nomes
//  - durante o arrasto/zoom pula os nomes; quando para, desenha completo
//  - hover/clique acham a pessoa por uma grade espacial (não percorrem todo mundo)
//  - fotos: cada uma carregada uma vez e recortada em círculo uma vez (cache)
import { LocateFixed, Maximize, Minus, Plus, Tag } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PeopleCluster, PeopleLayout, PeopleLens } from '@/lib/people-layout'
import { initials } from '@/lib/initials'

// cores vêm do tema (tokens em kith-tokens.css); relidas quando o tema muda
const TIER_VAR = ['var(--color-metal-700)', 'var(--color-dot-mid)', 'var(--color-dot-light)']
type Pal = { tier: string[]; onDark: string; ink: string; muted: string; surface: string; page: string; border: string; strong: string }
function readPal(): Pal {
  const cs = getComputedStyle(document.documentElement)
  const v = (n: string) => cs.getPropertyValue(n).trim()
  return {
    tier: [v('--color-metal-700'), v('--color-dot-mid'), v('--color-dot-light')], onDark: v('--color-on-dark'), ink: v('--color-ink'),
    muted: v('--color-metal-600'), surface: v('--color-stone-50'), page: v('--color-stone-100'), border: v('--color-border-strong'), strong: v('--color-metal-800'),
  }
}
const TIER_LABEL = ['próximos', 'conhecidos', 'periferia']
const CELL = 48
const LABEL_PAD = 30 // onde o ramo encosta no rótulo do grupo
const MIN_K = 0.05
const MAX_K = 6

type View = { k: number; x: number; y: number }
type Grid = Map<number, number[]>
const cellKey = (cx: number, cy: number) => (cx + 4096) * 8192 + (cy + 4096)

function buildGrid(l: PeopleLayout): Grid {
  const g: Grid = new Map()
  for (let i = 0; i < l.ids.length; i++) {
    const k = cellKey(Math.floor(l.x[i] / CELL), Math.floor(l.y[i] / CELL))
    const a = g.get(k)
    if (a) a.push(i); else g.set(k, [i])
  }
  return g
}

/** Pessoa sob o ponto (mundo), procurando só nas células vizinhas. */
function hitTest(l: PeopleLayout, g: Grid, wx: number, wy: number, slop: number): number {
  const cx = Math.floor(wx / CELL), cy = Math.floor(wy / CELL)
  let best = -1, bestD = Infinity
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    for (const i of g.get(cellKey(cx + dx, cy + dy)) ?? []) {
      const d = Math.hypot(l.x[i] - wx, l.y[i] - wy)
      if (d <= l.r[i] + slop && d < bestD) { best = i; bestD = d }
    }
  }
  return best
}

export default function PeopleCanvas({ lens, selectedId, onSelect, onSelectGroup, shifted }: {
  lens: PeopleLens; selectedId: number | null; onSelect: (id: number | null) => void; shifted: boolean
  /** clique no rótulo de um grupo */
  onSelectGroup: (g: PeopleCluster) => void
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [layout, setLayout] = useState<PeopleLayout | null>(null)
  const [error, setError] = useState(false)
  const grid = useRef<Grid>(new Map())
  const indexOf = useRef(new Map<number, number>())
  /** grupo -> pessoas que moram em outro grupo mas também estão nele (pontes) */
  const bridgesOf = useRef(new Map<number, number[]>())
  const view = useRef<View>({ k: 1, x: 0, y: 0 })
  const size = useRef({ w: 0, h: 0, dpr: 1 })
  const hover = useRef(-1)
  const hoverCluster = useRef(-1)
  const labelRects = useRef<{ ci: number; x: number; y: number; w: number; h: number }[]>([])
  const interacting = useRef(false)
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const frame = useRef(0)
  const photos = useRef(new Map<number, HTMLCanvasElement | 'loading' | 'error'>())
  const widths = useRef(new Map<string, number>()) // largura de cada rótulo, medida uma vez
  // iniciais desenhadas uma vez em imagem pequena e depois só copiadas (texto em canvas é caro)
  const sprites = useRef(new Map<string, HTMLCanvasElement>())
  const palRef = useRef<Pal | null>(null)
  const pal = () => (palRef.current ??= readPal())
  // um sprite por (iniciais, cor) em tamanho fixo; o zoom só escala a cópia
  const SPRITE = 64
  const budget = useRef(0) // quantos sprites novos ainda cabem neste quadro
  const initialsSprite = (text: string, color: string): HTMLCanvasElement | null => {
    const key = `${text}|${color}`
    let c = sprites.current.get(key)
    if (c) return c
    if (budget.current <= 0) return null // o resto fica pro próximo quadro (sem pico)
    budget.current--
    c = document.createElement('canvas')
    c.width = c.height = SPRITE
    const x = c.getContext('2d')!
    x.font = `600 ${SPRITE * 0.42}px ui-sans-serif, system-ui, sans-serif`
    x.fillStyle = color; x.textAlign = 'center'; x.textBaseline = 'middle'
    x.fillText(text, SPRITE / 2, SPRITE / 2 + 1)
    sprites.current.set(key, c)
    return c
  }
  // nomes dos grupos e das pessoas: dá pra desligar (fica salvo no navegador)
  const [labels, setLabels] = useState(true)
  const labelsRef = useRef(true)
  useEffect(() => { try { if (localStorage.getItem('kith.map.labels') === '0') { setLabels(false); labelsRef.current = false } } catch {} }, [])
  const [tip, setTip] = useState<{ x: number; y: number; name: string; tier: number; also: string[] } | null>(null)
  const selRef = useRef(selectedId)
  selRef.current = selectedId

  // ── dados ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    let off = false
    setError(false)
    fetch(`/api/network/constellation?lens=${lens}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((l: PeopleLayout) => {
      if (off) return
      // 1º texto numa fonte custa ~20ms uma vez só: paga agora, ocioso, e não no meio de um zoom
      const warm = () => {
        budget.current = 2
        const a = initialsSprite('AB', pal().onDark), b = initialsSprite('CD', pal().strong)
        const ctx = canvas.current?.getContext('2d')
        if (ctx && a && b) { ctx.drawImage(a, 0, 0, 2, 2); ctx.drawImage(b, 0, 0, 2, 2) } // o próximo quadro limpa
        schedule()
      }
      if ('requestIdleCallback' in window) window.requestIdleCallback(warm, { timeout: 500 }); else setTimeout(warm, 50)
      grid.current = buildGrid(l)
      indexOf.current = new Map(l.ids.map((id, i) => [id, i]))
      const bridges = new Map<number, number[]>()
      for (const [i, cs] of Object.entries(l.links ?? {})) for (const c of cs) bridges.set(c, [...(bridges.get(c) ?? []), Number(i)])
      bridgesOf.current = bridges
      setLayout(l)
    }).catch(() => !off && setError(true))
    return () => { off = true }
  }, [lens])

  // ── desenho ────────────────────────────────────────────────────────────────
  const photoFor = useCallback((pid: number): HTMLCanvasElement | null => {
    const c = photos.current.get(pid)
    if (c instanceof HTMLCanvasElement) return c
    if (c) return null
    photos.current.set(pid, 'loading')
    const img = new Image()
    img.onload = () => {
      const s = 96
      const cv = document.createElement('canvas')
      cv.width = cv.height = s
      const ctx = cv.getContext('2d')!
      ctx.beginPath(); ctx.arc(s / 2, s / 2, s / 2, 0, Math.PI * 2); ctx.clip()
      const m = Math.min(img.width, img.height)
      ctx.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, s, s)
      photos.current.set(pid, cv)
      schedule()
    }
    img.onerror = () => photos.current.set(pid, 'error')
    img.src = `/api/photo/${pid}`
    return null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const draw = useCallback(() => {
    const P = pal()
    frame.current = 0
    const cv = canvas.current
    const l = layout
    if (!cv || !l) return
    const t0 = performance.now()
    const { w, h, dpr } = size.current
    const ctx = cv.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const { k, x: tx, y: ty } = view.current
    const sx = (wx: number) => wx * k + tx
    const sy = (wy: number) => wy * k + ty
    const full = !interacting.current

    // foco: grupo sob o mouse, grupo da pessoa sob o mouse, ou da pessoa selecionada
    const selIdx = selRef.current != null ? indexOf.current.get(selRef.current) : undefined
    const focus = hoverCluster.current >= 0 ? hoverCluster.current
      : hover.current >= 0 ? l.cluster[hover.current]
      : selIdx !== undefined ? l.cluster[selIdx] : -1
    // pontes: a pessoa em foco acende também os outros grupos dela; um grupo em foco acende quem mora em outro grupo e também está nele
    const links = l.links ?? {}
    const focusPerson = hoverCluster.current >= 0 ? -1 : hover.current >= 0 ? hover.current : selIdx ?? -1
    const extra = new Set<number>(focusPerson >= 0 ? links[focusPerson] ?? [] : [])
    const bridged = new Set<number>(hoverCluster.current >= 0 ? bridgesOf.current.get(hoverCluster.current) ?? [] : [])
    const dimOther = (c: number) => focus >= 0 && c !== focus && !extra.has(c)
    const isLit = (i: number) => focus < 0 || !dimOther(l.cluster[i]) || bridged.has(i)

    // visíveis (com margem)
    const pad = 20
    const x0 = (-tx - pad) / k, x1 = (w - tx + pad) / k, y0 = (-ty - pad) / k, y1 = (h - ty + pad) / k
    const n = l.ids.length
    const visible: number[] = []
    for (let i = 0; i < n; i++) {
      const X = l.x[i], Y = l.y[i]
      if (X >= x0 && X <= x1 && Y >= y0 && Y <= y1) visible.push(i)
    }
    const youR = Math.max(16, l.you * k)

    // 1) ramos: você -> cada grupo (curva suave, cor do grupo)
    ctx.lineCap = 'round'
    l.clusters.forEach((c, ci) => {
      const X = sx(c.x), Y = sy(c.y)
      const d = Math.hypot(X - tx, Y - ty) || 1
      const ux = (X - tx) / d, uy = (Y - ty) / d
      const ax = tx + ux * youR, ay = ty + uy * youR
      const bx = X - ux * LABEL_PAD * Math.min(1, k), by = Y - uy * LABEL_PAD * Math.min(1, k)
      const bend = (ci % 2 ? 1 : -1) * 0.12 * d
      const mx = (ax + bx) / 2 - uy * bend, my = (ay + by) / 2 + ux * bend
      ctx.globalAlpha = dimOther(ci) ? 0.12 : focus === ci ? 0.95 : 0.5
      ctx.strokeStyle = c.tone
      ctx.lineWidth = focus === ci ? 2.4 : 1.4
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(mx, my, bx, by); ctx.stroke()
    })
    ctx.globalAlpha = 1

    // 2) raios: grupo -> cada pessoa visível (só com zoom suficiente; periferia sem raio)
    const byCluster = new Map<number, number[]>()
    for (const i of visible) {
      if (l.tier[i] === 2 || l.r[i] * k < 2) continue
      const a = byCluster.get(l.cluster[i])
      if (a) a.push(i); else byCluster.set(l.cluster[i], [i])
    }
    ctx.lineWidth = 1
    for (const [ci, ms] of byCluster) {
      const c = l.clusters[ci]
      const cx = sx(c.x), cy = sy(c.y)
      ctx.strokeStyle = c.tone
      ctx.globalAlpha = dimOther(ci) ? 0.06 : focus === ci ? 0.5 : 0.22
      ctx.beginPath()
      for (const i of ms) { ctx.moveTo(cx, cy); ctx.lineTo(sx(l.x[i]), sy(l.y[i])) }
      ctx.stroke()
    }
    ctx.globalAlpha = 1

    // 2b) pontes: tracejado da pessoa até o rótulo de cada outro grupo dela (ou, com um grupo em foco, de quem chega nele por ponte)
    const bridge = (i: number, ci: number) => {
      const c = l.clusters[ci]
      const X = sx(l.x[i]), Y = sy(l.y[i]), cx = sx(c.x), cy = sy(c.y)
      const dx = cx - X, dy = cy - Y, d = Math.hypot(dx, dy) || 1
      const bend = 0.18 * d
      ctx.strokeStyle = c.tone
      ctx.beginPath(); ctx.moveTo(X, Y); ctx.quadraticCurveTo((X + cx) / 2 - (dy / d) * bend, (Y + cy) / 2 + (dx / d) * bend, cx, cy); ctx.stroke()
    }
    ctx.setLineDash([6, 5]); ctx.lineWidth = 1.8; ctx.globalAlpha = 0.9
    if (focusPerson >= 0) for (const ci of links[focusPerson] ?? []) bridge(focusPerson, ci)
    else if (hoverCluster.current >= 0) for (const i of (bridgesOf.current.get(hoverCluster.current) ?? []).slice(0, 400)) bridge(i, hoverCluster.current)
    ctx.setLineDash([]); ctx.globalAlpha = 1

    // 3) pessoas: bolinhas em lote por camada; o grupo em foco fica por cima e os outros apagam
    const drawDots = (pred: (i: number) => boolean, alpha: number) => {
      ctx.globalAlpha = alpha
      for (let t = 2; t >= 0; t--) {
        ctx.fillStyle = P.tier[t]
        ctx.beginPath()
        for (const i of visible) {
          if (l.tier[i] !== t || !pred(i)) continue
          const r = l.r[i] * k
          const X = sx(l.x[i]), Y = sy(l.y[i])
          if (r < 1.6) { ctx.rect(X - 1, Y - 1, 2, 2); continue }
          ctx.moveTo(X + r, Y)
          ctx.arc(X, Y, r, 0, Math.PI * 2)
        }
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }
    if (focus >= 0) { drawDots((i) => !isLit(i), 0.3); drawDots((i) => isLit(i), 1) }
    else drawDots(() => true, 1)
    // contorno na cor do grupo quando a bolinha já tem tamanho
    for (const [ci, ms] of byCluster) {
      ctx.strokeStyle = l.clusters[ci].tone
      ctx.lineWidth = 1.5
      ctx.globalAlpha = dimOther(ci) ? 0.25 : 1
      ctx.beginPath()
      for (const i of ms) {
        const r = l.r[i] * k
        if (r < 4) continue
        const X = sx(l.x[i]), Y = sy(l.y[i])
        ctx.moveTo(X + r + 0.75, Y); ctx.arc(X, Y, r + 0.75, 0, Math.PI * 2)
      }
      ctx.stroke()
    }
    ctx.globalAlpha = 1

    // anel duplo: a pessoa também está em outro grupo ou setor
    ctx.strokeStyle = P.muted
    ctx.lineWidth = 1.2
    ctx.beginPath()
    for (const i of visible) {
      if (!links[i]) continue
      const r = l.r[i] * k
      if (r < 3 || !isLit(i)) continue
      const X = sx(l.x[i]), Y = sy(l.y[i])
      ctx.moveTo(X + r + 3.6, Y); ctx.arc(X, Y, r + 3.6, 0, Math.PI * 2)
    }
    ctx.stroke()

    // 4) fotos e iniciais quando a bolinha já tem tamanho pra isso
    budget.current = 12
    let pendingSprites = false
    for (const i of visible) {
      const r = l.r[i] * k
      if (r < 6) continue
      ctx.globalAlpha = isLit(i) ? 1 : 0.3
      const X = sx(l.x[i]), Y = sy(l.y[i])
      const pid = l.photo[i]
      const img = pid ? photoFor(pid) : null
      if (img) ctx.drawImage(img, X - r, Y - r, 2 * r, 2 * r)
      else if (r >= 11 && !/^[+\d(]/.test(l.names[i])) {
        // o sprite tem o tamanho da bolinha (texto a 0,42 do lado = 0,84 do raio)
        const spr = initialsSprite(initials(l.names[i]), l.tier[i] === 0 ? P.onDark : P.strong)
        if (spr) ctx.drawImage(spr, X - r, Y - r, 2 * r, 2 * r)
        else pendingSprites = true
      }
    }
    ctx.globalAlpha = 1

    // quantos outros grupos, quando a bolinha é grande o bastante pra caber o número
    ctx.font = '700 9px ui-sans-serif, system-ui, sans-serif'
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    for (const i of visible) {
      const n = links[i]?.length
      const r = l.r[i] * k
      if (!n || r < 9 || !isLit(i)) continue
      const X = sx(l.x[i]) + r * 0.78, Y = sy(l.y[i]) - r * 0.78
      ctx.fillStyle = P.muted
      ctx.beginPath(); ctx.arc(X, Y, 6, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = P.surface
      ctx.fillText(`+${n}`, X, Y + 0.5)
    }

    // 5) nomes das pessoas (só parado e perto o bastante; um rótulo não cobre o outro)
    const taken: { x: number; y: number; w: number; h: number }[] = []
    const free = (x: number, y: number, bw: number, bh: number) => !taken.some((b) => Math.abs(b.x - x) < (b.w + bw) / 2 + 4 && Math.abs(b.y - y) < (b.h + bh) / 2 + 2)

    // 6) rótulos dos grupos (como as seções do mapa): pílula com bolinha da cor, nome e quantas pessoas
    labelRects.current = []
    const showLabels = labelsRef.current
    ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif'
    ctx.textBaseline = 'middle'
    const clusterOrder = !showLabels ? [] : l.clusters.map((_, ci) => ci).sort((a, b) => (a === focus ? -1 : b === focus ? 1 : l.clusters[b].close * 10 + l.clusters[b].count - (l.clusters[a].close * 10 + l.clusters[a].count)))
    for (const ci of clusterOrder) {
      const c = l.clusters[ci]
      const X = sx(c.x), Y = sy(c.y)
      if (X < -200 || X > w + 200 || Y < -40 || Y > h + 40) continue
      const name = c.name.length > 28 ? `${c.name.slice(0, 27)}…` : c.name
      const count = (c.count + (c.linked ?? 0)).toLocaleString('pt-BR')
      const key = `${name}|${count}`
      let tw = widths.current.get(key)
      if (tw === undefined) { tw = ctx.measureText(name).width + 8 + ctx.measureText(count).width; widths.current.set(key, tw) }
      const bw = tw + 30, bh = 26
      if (ci !== focus && !free(X, Y, bw, bh)) continue
      taken.push({ x: X, y: Y, w: bw, h: bh })
      labelRects.current.push({ ci, x: X - bw / 2, y: Y - bh / 2, w: bw, h: bh })
      ctx.globalAlpha = dimOther(ci) ? 0.45 : 1
      ctx.fillStyle = P.surface
      ctx.strokeStyle = focus === ci ? c.tone : P.border
      ctx.lineWidth = focus === ci ? 2 : 1
      ctx.beginPath(); ctx.roundRect(X - bw / 2, Y - bh / 2, bw, bh, 13); ctx.fill(); ctx.stroke()
      ctx.fillStyle = c.tone
      ctx.beginPath(); ctx.arc(X - bw / 2 + 13, Y, 4, 0, Math.PI * 2); ctx.fill()
      ctx.textAlign = 'left'
      ctx.fillStyle = P.ink
      ctx.fillText(name, X - bw / 2 + 22, Y + 0.5)
      ctx.fillStyle = P.muted
      ctx.textAlign = 'right'
      ctx.fillText(count, X + bw / 2 - 10, Y + 0.5)
    }
    ctx.globalAlpha = 1
    ctx.textAlign = 'center'

    if (full && showLabels) {
      ctx.font = '500 12px ui-sans-serif, system-ui, sans-serif'
      ctx.textBaseline = 'top'
      const order = visible.filter((i) => l.r[i] * k >= 7 && isLit(i)).sort((a, b) => l.r[b] - l.r[a])
      for (const i of order.slice(0, 250)) {
        const X = sx(l.x[i]), Y = sy(l.y[i]) + l.r[i] * k + 3
        const label = l.names[i].length > 22 ? `${l.names[i].slice(0, 21)}…` : l.names[i]
        let tw = widths.current.get(label)
        if (tw === undefined) { tw = ctx.measureText(label).width; widths.current.set(label, tw) }
        if (!free(X, Y + 7, tw, 15)) continue
        taken.push({ x: X, y: Y + 7, w: tw, h: 15 })
        const ga = ctx.globalAlpha
        ctx.globalAlpha = ga * 0.85
        ctx.fillStyle = P.page
        ctx.fillRect(X - tw / 2 - 3, Y - 1, tw + 6, 15)
        ctx.globalAlpha = ga
        ctx.fillStyle = P.ink
        ctx.fillText(label, X, Y)
      }
    }

    // 7) você
    ctx.fillStyle = P.strong
    ctx.beginPath(); ctx.arc(tx, ty, youR, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = P.onDark
    ctx.font = `600 ${Math.round(Math.min(18, youR * 0.45))}px ui-sans-serif, system-ui, sans-serif`
    ctx.textBaseline = 'middle'
    ctx.fillText('você', tx, ty + 0.5)

    // 8) destaque: hover e selecionado
    const ring = (i: number, color: string, width: number) => {
      const r = Math.max(l.r[i] * k, 3) + width / 2 + 1.5
      ctx.strokeStyle = color; ctx.lineWidth = width
      ctx.beginPath(); ctx.arc(sx(l.x[i]), sy(l.y[i]), r, 0, Math.PI * 2); ctx.stroke()
    }
    if (selIdx !== undefined) ring(selIdx, '#2EC4DA', 3)
    if (hover.current >= 0 && hover.current !== selIdx) ring(hover.current, 'rgba(46, 196, 218, 0.7)', 2)

    if (pendingSprites) schedule()
    const dt = performance.now() - t0
    const perf = ((window as unknown as { __kithPeoplePerf?: number[] }).__kithPeoplePerf ??= [])
    perf.push(dt)
    if (perf.length > 300) perf.shift()
  }, [layout, photoFor])

  const drawRef = useRef(draw)
  drawRef.current = draw
  function schedule() {
    if (!frame.current) frame.current = requestAnimationFrame(() => drawRef.current())
  }
  /** Em movimento: frames leves; 140ms parado: frame completo. */
  const moving = () => {
    interacting.current = true
    if (idleTimer.current) clearTimeout(idleTimer.current)
    idleTimer.current = setTimeout(() => { interacting.current = false; schedule() }, 140)
    schedule()
  }

  // ── tamanho do canvas ──────────────────────────────────────────────────────
  useEffect(() => {
    const el = wrap.current, cv = canvas.current
    if (!el || !cv) return
    const ro = new ResizeObserver(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = el.clientWidth, h = el.clientHeight
      size.current = { w, h, dpr }
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr)
      cv.style.width = `${w}px`; cv.style.height = `${h}px`
      schedule()
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // ── tema: troca de claro/escuro relê as cores e redesenha ────────────────────
  useEffect(() => {
    const mo = new MutationObserver(() => { palRef.current = null; schedule() })
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => mo.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── câmera ─────────────────────────────────────────────────────────────────
  const anim = useRef(0)
  const animateTo = useCallback((to: View, ms = 420) => {
    cancelAnimationFrame(anim.current)
    const from = { ...view.current }
    const t0 = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / ms)
      const e = 1 - Math.pow(1 - t, 3)
      // interpola a escala em log (zoom parece linear)
      const k = Math.exp(Math.log(from.k) + (Math.log(to.k) - Math.log(from.k)) * e)
      view.current = { k, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e }
      interacting.current = t < 1
      drawRef.current()
      if (t < 1) anim.current = requestAnimationFrame(step)
    }
    anim.current = requestAnimationFrame(step)
  }, [])

  const fit = useCallback((animate = true) => {
    const l = layout
    const { w, h } = size.current
    if (!l || !w) return
    const k = Math.min(w, h) / (2 * (l.extent + 60))
    const to = { k, x: w / 2 - (shifted ? 200 : 0), y: h / 2 + 20 }
    if (animate) animateTo(to); else { view.current = to; schedule() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, shifted, animateTo])

  const fitted = useRef<PeopleLayout | null>(null)
  useEffect(() => {
    if (layout && fitted.current !== layout && size.current.w) {
      const first = !fitted.current
      fitted.current = layout
      fit(!first)
    }
  }, [layout, fit])

  const focusOn = useCallback((id: number) => {
    const l = layout
    const i = indexOf.current.get(id)
    if (!l || i === undefined) return
    const { w, h } = size.current
    const k = Math.max(view.current.k, Math.min(MAX_K, 14 / Math.max(l.r[i], 3)))
    animateTo({ k, x: (w - (shifted ? 400 : 0)) / 2 - l.x[i] * k, y: h / 2 - l.y[i] * k })
  }, [layout, shifted, animateTo])

  // seleção vinda de fora (busca, link): centraliza se estiver no mapa.
  // Clique no canvas: sem zoom; só desliza pro lado se o painel da direita for cobrir a pessoa.
  const lastFocus = useRef<number | null>(null)
  const fromClick = useRef(false)
  useEffect(() => {
    const clicked = fromClick.current
    fromClick.current = false
    if (selectedId != null && selectedId !== lastFocus.current && layout?.ids.length) {
      lastFocus.current = selectedId
      const { w, h } = size.current
      const i = indexOf.current.get(selectedId)
      if (i === undefined) { schedule(); return }
      const X = layout.x[i] * view.current.k + view.current.x, Y = layout.y[i] * view.current.k + view.current.y
      if (clicked) {
        if (X > w - 440) animateTo({ ...view.current, x: view.current.x - (X - (w - 440) + 60) }, 300)
        schedule()
        return
      }
      if (X < 40 || X > w - 440 || Y < 80 || Y > h - 40 || layout.r[i] * view.current.k < 6) focusOn(selectedId)
    }
    if (selectedId == null) lastFocus.current = null
    schedule()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, layout, focusOn])

  useEffect(() => { schedule() }, [draw]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── interação ──────────────────────────────────────────────────────────────
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null)
  const toWorld = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect()
    const { k, x, y } = view.current
    return { sx: e.clientX - r.left, sy: e.clientY - r.top, wx: (e.clientX - r.left - x) / k, wy: (e.clientY - r.top - y) / k }
  }

  useEffect(() => {
    const cv = canvas.current
    if (!cv) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      cancelAnimationFrame(anim.current)
      const { sx, sy } = toWorld(e)
      const v = view.current
      const k = Math.min(MAX_K, Math.max(MIN_K, v.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018))))
      view.current = { k, x: sx - ((sx - v.x) / v.k) * k, y: sy - ((sy - v.y) / v.k) * k }
      setTip(null)
      moving()
    }
    cv.addEventListener('wheel', onWheel, { passive: false })
    return () => cv.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onPointerDown = (e: React.PointerEvent) => {
    cancelAnimationFrame(anim.current)
    ;(e.target as Element).setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, vx: view.current.x, vy: view.current.y, moved: false }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (d) {
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) { d.moved = true; setTip(null) }
      if (d.moved) {
        view.current = { ...view.current, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y }
        moving()
      }
      return
    }
    const l = layout
    if (!l) return
    const p = toWorld(e)
    const lab = labelRects.current.find((b) => p.sx >= b.x && p.sx <= b.x + b.w && p.sy >= b.y && p.sy <= b.y + b.h)
    const hc = lab ? lab.ci : -1
    if (hc !== hoverCluster.current) {
      hoverCluster.current = hc
      if (hc >= 0) { hover.current = -1; setTip(null) }
      canvas.current!.style.cursor = hc >= 0 ? 'pointer' : 'grab'
      schedule()
    }
    if (hc >= 0) return
    const i = hitTest(l, grid.current, p.wx, p.wy, 4 / view.current.k)
    if (i !== hover.current) {
      hover.current = i
      canvas.current!.style.cursor = i >= 0 ? 'pointer' : 'grab'
      setTip(i >= 0 ? { x: p.sx, y: p.sy, name: l.names[i], tier: l.tier[i], also: (l.links?.[i] ?? []).map((c) => l.clusters[c].name) } : null)
      schedule()
    } else if (i >= 0) setTip((t) => (t ? { ...t, x: p.sx, y: p.sy } : t))
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (d?.moved || !layout) return
    const p = toWorld(e)
    const lab = labelRects.current.find((b) => p.sx >= b.x && p.sx <= b.x + b.w && p.sy >= b.y && p.sy <= b.y + b.h)
    if (lab) { onSelectGroup(layout.clusters[lab.ci]); return }
    const i = hitTest(layout, grid.current, p.wx, p.wy, 4 / view.current.k)
    fromClick.current = true // a pessoa já está na tela: a câmera não dá zoom
    onSelect(i >= 0 ? layout.ids[i] : null)
  }

  const zoomBy = (f: number) => {
    const { w, h } = size.current
    const v = view.current
    const k = Math.min(MAX_K, Math.max(MIN_K, v.k * f))
    animateTo({ k, x: w / 2 - ((w / 2 - v.x) / v.k) * k, y: h / 2 - ((h / 2 - v.y) / v.k) * k }, 220)
  }

  const counts = layout ? [0, 1, 2].map((t) => layout.tier.filter((x) => x === t).length) : null
  const bridgeCount = layout ? Object.keys(layout.links ?? {}).length : 0
  return (
    <div ref={wrap} className="people-canvas">
      <canvas ref={canvas} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onPointerLeave={() => { if (!drag.current) { hover.current = -1; hoverCluster.current = -1; setTip(null); schedule() } }} style={{ cursor: 'grab', touchAction: 'none' }} />
      {!layout && !error && <div className="people-canvas__state label">carregando {lens === 'todos' ? 'todo mundo' : 'pessoas'}…</div>}
      {error && <div className="people-canvas__state label">não deu pra carregar</div>}
      {tip && <div className="people-canvas__tip" style={{ left: tip.x + 14, top: tip.y + 12 }}><b>{tip.name}</b><span>{TIER_LABEL[tip.tier].replace(/s$/, '')}</span>{tip.also.length > 0 && <span>também em {tip.also.join(', ')}</span>}</div>}
      {counts && (
        <div className="people-canvas__legend">
          {counts.map((c, t) => c > 0 && <span key={t}><i style={{ background: TIER_VAR[t] }} />{c.toLocaleString('pt-BR')} {TIER_LABEL[t]}</span>)}
          {bridgeCount > 0 && <span title="Passe o mouse na pessoa para ver os outros grupos dela"><i className="people-canvas__ring" />{bridgeCount.toLocaleString('pt-BR')} em mais de um grupo</span>}
        </div>
      )}
      <div className={`people-canvas__zoom map-zoom ${shifted ? 'is-shifted' : ''}`}>
        <button type="button" onClick={() => zoomBy(1.6)} aria-label="Aproximar" title="Aproximar"><Plus size={15} /></button>
        <button type="button" onClick={() => zoomBy(1 / 1.6)} aria-label="Afastar" title="Afastar"><Minus size={15} /></button>
        <button type="button" onClick={() => fit()} aria-label="Enquadrar tudo" title="Enquadrar tudo"><Maximize size={14} /></button>
        <button type="button" aria-pressed={labels} className={labels ? '' : 'is-off'} title={labels ? 'Esconder nomes' : 'Mostrar nomes'} aria-label={labels ? 'Esconder nomes' : 'Mostrar nomes'}
          onClick={() => { const v = !labels; setLabels(v); labelsRef.current = v; try { localStorage.setItem('kith.map.labels', v ? '1' : '0') } catch {}; schedule() }}>
          <Tag size={14} />
        </button>
        {selectedId != null && <button type="button" onClick={() => focusOn(selectedId)} aria-label="Centralizar na seleção" title="Centralizar na seleção"><LocateFixed size={14} /></button>}
      </div>
    </div>
  )
}
