'use client'
import { useId, useRef } from 'react'
import { KITH_PATH } from './kith-mark'

// Marca do Kith em contorno (traço por dentro da forma). Parada, só o contorno na cor --color-mark;
// com o cursor em cima, um brilho --color-mark-glare acende e segue o mouse (glare).
// Cores no tema: claro rgb(154)/rgb(231), escuro rgb(30)/rgb(116) — ver kith-tokens.css.

const W = 252, H = 514

export function KithMarkGlare({ height = 150, stroke = 14, className = '' }: { height?: number; stroke?: number; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const svg = useRef<SVGSVGElement>(null)
  const grad = useRef<SVGRadialGradientElement>(null)
  const glare = useRef<SVGGElement>(null)
  const target = useRef({ x: W / 2, y: H / 2 })
  const pos = useRef({ x: W / 2, y: H / 2 })
  const raf = useRef(0)

  // segue o cursor com um pouco de atraso (lerp), pra parecer luz e não um ponteiro
  const tick = () => {
    const p = pos.current, t = target.current
    p.x += (t.x - p.x) * 0.18
    p.y += (t.y - p.y) * 0.18
    grad.current?.setAttribute('cx', String(p.x))
    grad.current?.setAttribute('cy', String(p.y))
    raf.current = Math.abs(t.x - p.x) + Math.abs(t.y - p.y) > 0.5 ? requestAnimationFrame(tick) : 0
  }
  const move = (e: React.PointerEvent) => {
    const r = svg.current?.getBoundingClientRect()
    if (!r) return
    target.current = { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }
    if (!raf.current) raf.current = requestAnimationFrame(tick)
  }
  const enter = (e: React.PointerEvent) => {
    const r = svg.current?.getBoundingClientRect()
    if (r) pos.current = { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H } // acende onde entrou
    move(e)
    if (glare.current) glare.current.style.opacity = '1'
  }
  const leave = () => { if (glare.current) glare.current.style.opacity = '0' }

  return (
    <span className={`kith-mark-glare ${className}`} onPointerEnter={enter} onPointerMove={move} onPointerLeave={leave}>
      <svg ref={svg} width={(height * W) / H} height={height} viewBox={`0 0 ${W} ${H}`} fill="none" aria-hidden>
        <defs>
          {/* máscara = a própria forma: o traço fica só do lado de dentro (metade da largura) */}
          <mask id={`m${uid}`} maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
            <path d={KITH_PATH} fill="white" fillRule="evenodd" clipRule="evenodd" />
          </mask>
          <radialGradient ref={grad} id={`g${uid}`} gradientUnits="userSpaceOnUse" cx={W / 2} cy={H / 2} r="170">
            <stop offset="0" style={{ stopColor: 'var(--color-mark-glare)', stopOpacity: 1 }} />
            <stop offset="0.55" style={{ stopColor: 'var(--color-mark-glare)', stopOpacity: 0.35 }} />
            <stop offset="1" style={{ stopColor: 'var(--color-mark-glare)', stopOpacity: 0 }} />
          </radialGradient>
        </defs>
        <path d={KITH_PATH} mask={`url(#m${uid})`} strokeWidth={stroke} style={{ stroke: 'var(--color-mark)' }} />
        <g ref={glare} style={{ opacity: 0, transition: 'opacity 260ms ease' }}>
          <path d={KITH_PATH} mask={`url(#m${uid})`} strokeWidth={stroke} stroke={`url(#g${uid})`} />
        </g>
      </svg>
    </span>
  )
}
