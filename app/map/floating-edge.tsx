'use client'
// Aresta sem ponto fixo: sai do lado de cada nó voltado pro outro e desenha um S suave,
// então o mapa lê igual seja qual for o layout ou o arrasto.
import { BaseEdge, useInternalNode, type EdgeProps, type InternalNode } from '@xyflow/react'
import { memo } from 'react'
import type { MapEdge } from '@/lib/map-graph'

type Pt = { x: number; y: number }

function box(node: InternalNode) {
  const { x, y } = node.internals.positionAbsolute
  const w = node.measured.width ?? node.width ?? 0
  const h = node.measured.height ?? node.height ?? 0
  return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 }
}

function anchor(node: InternalNode, toward: Pt, horizontal: boolean): Pt {
  const b = box(node)
  if (horizontal) return { x: toward.x >= b.cx ? b.x + b.w : b.x, y: b.cy }
  return { x: b.cx, y: toward.y >= b.cy ? b.y + b.h : b.y }
}

function FloatingEdgeImpl({ id, source, target, style, markerEnd }: EdgeProps<MapEdge>) {
  const s = useInternalNode(source)
  const t = useInternalNode(target)
  if (!s || !t) return null
  const sb = box(s)
  const tb = box(t)
  const horizontal = Math.abs(tb.cx - sb.cx) >= Math.abs(tb.cy - sb.cy) * 0.8
  const a = anchor(s, { x: tb.cx, y: tb.cy }, horizontal)
  const b = anchor(t, { x: sb.cx, y: sb.cy }, horizontal)
  const c1: Pt = horizontal ? { x: a.x + (b.x - a.x) * 0.5, y: a.y } : { x: a.x, y: a.y + (b.y - a.y) * 0.5 }
  const c2: Pt = horizontal ? { x: b.x - (b.x - a.x) * 0.5, y: b.y } : { x: b.x, y: b.y - (b.y - a.y) * 0.5 }
  return <BaseEdge id={id} path={`M ${a.x},${a.y} C ${c1.x},${c1.y} ${c2.x},${c2.y} ${b.x},${b.y}`} style={style} markerEnd={markerEnd} interactionWidth={10} />
}

export const FloatingEdge = memo(FloatingEdgeImpl)
