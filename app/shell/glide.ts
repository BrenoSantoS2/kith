'use client'
import { useLayoutEffect, useRef, useState } from 'react'

/** Destaque que desliza até a linha sob o ponteiro (linhas marcadas com data-glide; o host é position: relative). */
export function useGlide<T extends HTMLElement = HTMLDivElement>() {
  const host = useRef<T>(null)
  const [box, setBox] = useState<{ top: number; height: number } | null>(null)
  const onOver = (e: React.PointerEvent) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-glide]')
    if (!row || !host.current?.contains(row)) return
    setBox({ top: row.offsetTop, height: row.offsetHeight })
  }
  return { host, box, bind: { onPointerOver: onOver, onPointerLeave: () => setBox(null) } }
}

/** Filete do item ativo: desliza entre as linhas data-glide do host (sem animação no primeiro paint). */
export function useActiveIndicator(host: React.RefObject<HTMLElement | null>, index: number, deps: unknown[] = []) {
  const indicator = useRef<HTMLSpanElement>(null)
  const animated = useRef(false)
  useLayoutEffect(() => {
    const el = indicator.current
    const row = host.current?.querySelectorAll<HTMLElement>('[data-glide]')[index]
    if (!el || !row) return
    el.style.transition = animated.current ? 'top 300ms cubic-bezier(0.4,0,0.2,1), height 300ms cubic-bezier(0.4,0,0.2,1)' : 'none'
    el.style.top = `${row.offsetTop + 6}px`
    el.style.height = `${row.offsetHeight - 12}px`
    const f = requestAnimationFrame(() => { animated.current = true })
    return () => cancelAnimationFrame(f)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, host, ...deps])
  return indicator
}
