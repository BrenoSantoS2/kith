'use client'
// O mapa mental: canvas React Flow sobre o grafo de lib/map-graph.ts.
//
//   • hover num card    → ele e tudo ligado a ele acendem, o resto apaga
//   • hover numa seção  → acende quem está nela e quem faz ponte pra ela
//   • clique            → inspector à direita (pessoa ou círculo)
//   • busca             → pula até a pessoa/círculo e abre o inspector
//   • lente + camadas   → quem aparece (próximos / + conhecidos / todos) e quais seções
// Cards arrastados mantêm o lugar até "reorganizar".
import {
  Background, BackgroundVariant, MiniMap, Panel, ReactFlow, ReactFlowProvider, useNodesInitialized, useNodesState, useReactFlow,
  type NodeMouseHandler, type OnNodeDrag, type XYPosition,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { ChevronDown, ChevronUp, List, LocateFixed, Maximize, Minus, Network, Plus, RotateCcw, Search, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  buildMapGraph, DEFAULT_OPTIONS, neighborhood, nodeIdForSelection, searchMap, selectionForNode,
  type Lens, type MapEdge, type MapNode, type MapOptions, type MapSelection,
} from '@/lib/map-graph'
import type { MapModel } from '@/lib/map-model'
import { buildProGraph, SECTOR_TONES } from '@/lib/pro-graph'
import type { ProModel } from '@/lib/pro-model'
import type { Person } from '@/lib/manual-network'
import { FloatingEdge } from './floating-edge'
import { GlidePillTabs } from '@/components/microkit/glide-pill-tabs'
import Inspector from './inspector'
import ListView from './list-view'
import PeopleCanvas from './people-canvas'
import { nodeTypes } from './nodes'
import './map.css'

const edgeTypes = { floating: FloatingEdge }
const FIT = { padding: { top: '84px', bottom: '48px', left: '48px', right: '48px' }, maxZoom: 1, duration: 450 } as const
const INSPECTOR_WIDTH = 400
const OPTIONS_KEY = 'kith.map.options'


/** hasPro: tem alguma empresa. Sem nenhuma, o modo Profissional some e o mapa abre no Social. */
type Props = { model: MapModel; pro: ProModel; people: Person[]; hasPro: boolean; initialFocus: MapSelection | null; initialView?: MapOptions['view']; initialMode?: MapOptions['mode'] }

export default function MindMap(props: Props) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  )
}

function readOptions(): MapOptions {
  try {
    const raw = localStorage.getItem(OPTIONS_KEY)
    // camadas sem botão: sempre ligadas, mesmo que alguém tenha desligado antes
    // e sempre todo mundo (sem filtro de quem aparece)
    const { view, mode } = raw ? JSON.parse(raw) as Partial<MapOptions> : {}
    return { ...DEFAULT_OPTIONS, ...(view && { view }), ...(mode && { mode }) }
  } catch {
    return DEFAULT_OPTIONS
  }
}

function Canvas({ model, pro, people: roster, hasPro, initialFocus, initialView, initialMode }: Props) {
  const rf = useReactFlow<MapNode, MapEdge>()
  const [options, setOptions] = useState<MapOptions>(DEFAULT_OPTIONS)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const o = readOptions()
    // link pra empresa/setor abre no profissional; pra círculo, no social
    if (initialFocus?.kind === 'company' || initialFocus?.kind === 'sector') o.mode = 'pro'
    if (initialFocus?.kind === 'circle') o.mode = 'social'
    if (initialView) o.view = initialView
    if (initialMode) o.mode = initialMode
    if (!hasPro && o.mode === 'pro') o.mode = 'social'
    setOptions(o)
    setReady(true)
  }, [initialFocus, initialView, initialMode, hasPro])
  const graph = useMemo(() => (
    options.mode === 'pro' ? buildProGraph(pro, model, options)
    : options.mode === 'pessoas' ? { nodes: [], edges: [], hiddenCircles: 0 } // desenhado em canvas (people-canvas.tsx)
    : buildMapGraph(model, options)
  ), [model, pro, options])

  // ── nós arrastáveis, re-semeados quando o grafo muda ───────────────────────
  const dragged = useRef(new Map<string, XYPosition>())
  const [nodes, setNodes, onNodesChange] = useNodesState<MapNode>(graph.nodes)
  useEffect(() => {
    setNodes(graph.nodes.map((n) => {
      const pos = dragged.current.get(n.id)
      return pos ? ({ ...n, position: pos } as MapNode) : n
    }))
  }, [graph.nodes, setNodes])

  const refit = useRef(false)
  const changeOptions = useCallback((next: MapOptions) => {
    refit.current = true
    setOptions(next)
    try { localStorage.setItem(OPTIONS_KEY, JSON.stringify(next)) } catch { /* ignora */ }
  }, [])
  useEffect(() => {
    if (!refit.current) return
    refit.current = false
    requestAnimationFrame(() => void rf.fitView(FIT))
  }, [nodes, rf])

  const resetLayout = useCallback(() => {
    dragged.current.clear()
    setNodes(graph.nodes)
    requestAnimationFrame(() => void rf.fitView(FIT))
  }, [graph.nodes, setNodes, rf])

  // ── seleção e destaque ─────────────────────────────────────────────────────
  const [selection, setSelection] = useState<MapSelection | null>(initialFocus)
  const selectedId = nodeIdForSelection(selection)
  // destaque (apaga o resto) só com seleção; hover não mexe no grafo, pra não pesar ao passar o mouse
  const focusId = selectedId && nodes.some((n) => n.id === selectedId) ? selectedId : null
  const hood = useMemo(() => (focusId ? neighborhood(graph.nodes, graph.edges, focusId) : null), [graph, focusId])

  // Só os nós/linhas destacados ganham objeto novo; o resto fica igual (o ReactFlow nem re-renderiza)
  // e apaga por CSS via .has-focus no contêiner.
  const displayNodes = useMemo(() => nodes.map((n) => {
    const lit = hood?.nodes.has(n.id) && n.type !== 'you'
    const selected = n.id === selectedId
    if (!lit && !selected) return n
    return { ...n, className: [selected ? 'is-selected' : '', lit ? 'is-lit' : ''].filter(Boolean).join(' ') } as MapNode
  }), [nodes, hood, selectedId])

  const baseEdges = useMemo(() => graph.edges.map((e) => ({
    ...e,
    className: `map-edge map-edge--${e.data!.kind}`,
    style: { '--edge-color': e.data!.color } as CSSProperties,
    zIndex: 0,
  } as MapEdge)), [graph.edges])
  const displayEdges = useMemo(() => (hood
    ? baseEdges.map((e) => (hood.edges.has(e.id) ? ({ ...e, className: `${e.className} is-lit`, zIndex: 2 } as MapEdge) : e))
    : baseEdges), [baseEdges, hood])

  // ── câmera ─────────────────────────────────────────────────────────────────
  // Posição vem do próprio layout (determinístico): filho = posição do pai + relativa.
  const centerOn = useCallback((sel: MapSelection) => {
    const id = nodeIdForSelection(sel)
    const n = id ? nodes.find((x) => x.id === id) : null
    if (!n) return
    const parent = n.parentId ? nodes.find((x) => x.id === n.parentId) : null
    const x = n.position.x + (parent?.position.x ?? 0)
    const y = n.position.y + (parent?.position.y ?? 0)
    const w = n.width ?? 0
    const h = n.height ?? 0
    const zoom = Math.max(rf.getZoom(), sel.kind === 'person' || sel.kind === 'company' ? 0.95 : 0.7)
    void rf.setCenter(x + w / 2 + INSPECTOR_WIDTH / 2 / zoom, y + h / 2, { zoom, duration: 500 })
  }, [rf, nodes])

  const initialized = useNodesInitialized()
  const pendingFocus = useRef(!!initialFocus)
  useEffect(() => {
    if (ready && initialized && pendingFocus.current && initialFocus) {
      pendingFocus.current = false
      requestAnimationFrame(() => centerOn(initialFocus))
    }
  }, [ready, initialized, initialFocus, centerOn])

  const select = useCallback((sel: MapSelection | null, pan = false) => {
    setSelection(sel)
    const url = new URL(window.location.href)
    if (sel) url.searchParams.set('focus', sel.kind === 'person' ? `person:${sel.id}` : `${sel.kind}:${sel.key}`)
    else url.searchParams.delete('focus')
    window.history.replaceState(null, '', url)
    if (sel && pan) requestAnimationFrame(() => centerOn(sel))
  }, [centerOn])

  const onNodeClick: NodeMouseHandler<MapNode> = useCallback((_, node) => {
    const sel = selectionForNode(node)
    if (sel) select(sel)
  }, [select])
  const onNodeDragStop: OnNodeDrag<MapNode> = useCallback((_, node) => { dragged.current.set(node.id, node.position) }, [])

  const cardCount = graph.nodes.filter((n) => n.type !== 'section').length

  const isList = options.view === 'lista'
  // busca única: empresa/setor abrem o profissional, círculo o social; pessoa fica no modo atual.
  // Se o modo muda, centraliza quando o nó aparecer no grafo novo.
  const pendingJump = useRef<MapSelection | null>(null)
  const jump = useCallback((sel: MapSelection) => {
    const need = sel.kind === 'company' || sel.kind === 'sector' ? 'pro' : sel.kind === 'circle' && options.mode === 'pro' ? 'social' : options.mode
    if (need !== options.mode) {
      pendingJump.current = isList ? null : sel
      setSelection(sel)
      changeOptions({ ...options, mode: need })
      const url = new URL(window.location.href)
      url.searchParams.set('focus', sel.kind === 'person' ? `person:${sel.id}` : `${sel.kind}:${sel.key}`)
      window.history.replaceState(null, '', url)
      return
    }
    select(sel, !isList)
  }, [options, isList, changeOptions, select])
  useEffect(() => {
    const sel = pendingJump.current
    const id = sel ? nodeIdForSelection(sel) : null
    if (!sel || !initialized || !id || !nodes.some((n) => n.id === id)) return
    pendingJump.current = null
    requestAnimationFrame(() => centerOn(sel))
  }, [nodes, initialized, centerOn])

  const toolbar = <Toolbar model={model} pro={pro} hasPro={hasPro} options={options} onOptions={changeOptions} hiddenCircles={isList ? 0 : graph.hiddenCircles} onJump={jump} />

  if (isList) {
    return (
      <div className="map-canvas">
        <div className="map-list-toolbar">{toolbar}</div>
        <ListView model={model} pro={pro} people={roster} options={options} selection={selection} onSelect={(s) => select(s)} />
        {selection && <Inspector model={model} pro={pro} people={roster} selection={selection} onSelect={(s) => select(s)} onClose={() => select(null)} />}
      </div>
    )
  }

  // toolbar no mesmo lugar da árvore nos dois modos: trocar Profissional/Social/Pessoas só remonta o canvas
  const people = options.mode === 'pessoas'
  return (
    <div className={`map-canvas ${hood && !people ? 'has-focus' : ''}`}>
      <div className="map-toolbar">{toolbar}</div>
      {people ? (
        <PeopleCanvas lens={options.lens} shifted={!!selection}
          selectedId={selection?.kind === 'person' ? selection.id : null}
          onSelect={(id) => select(id == null ? null : { kind: 'person', id })}
          onSelectGroup={(g) => { if (g.kind !== 'rest') select({ kind: g.kind, key: g.key }) }} />
      ) : (
      <ReactFlow<MapNode, MapEdge>
        nodes={displayNodes}
        edges={displayEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={onNodeClick}
        onNodeDragStop={onNodeDragStop}
        onPaneClick={() => select(null)}
        fitView={!initialFocus}
        fitViewOptions={FIT}
        minZoom={0.06}
        maxZoom={2.2}
        elementsSelectable={false}
        nodesConnectable={false}
        edgesFocusable={false}
        zoomOnDoubleClick={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} color="var(--color-dot)" />

        <Panel position="bottom-left" className="!m-4">
          <Legend />
        </Panel>

        <Panel position="bottom-right" className={`map-controls ${selection ? 'is-shifted' : ''}`}>
          {cardCount > 40 && (
            <MiniMap<MapNode>
              className="map-minimap" pannable zoomable maskColor="color-mix(in srgb, var(--color-stone-200) 70%, transparent)" bgColor="var(--color-stone-50)" nodeBorderRadius={6}
              nodeColor={(n) => (n.type === 'you' ? 'var(--color-metal-700)' : n.type === 'section' ? 'color-mix(in srgb, var(--color-border-strong) 25%, transparent)' : n.type === 'company' ? 'var(--color-metal-600)' : 'var(--color-border-strong)')}
            />
          )}
          <div className="map-zoom">
            <button type="button" onClick={() => void rf.zoomIn({ duration: 200 })} aria-label="Aproximar" title="Aproximar"><Plus size={15} /></button>
            <button type="button" onClick={() => void rf.zoomOut({ duration: 200 })} aria-label="Afastar" title="Afastar"><Minus size={15} /></button>
            <button type="button" onClick={() => void rf.fitView(FIT)} aria-label="Enquadrar tudo" title="Enquadrar tudo"><Maximize size={14} /></button>
            {selection && <button type="button" onClick={() => centerOn(selection)} aria-label="Centralizar na seleção" title="Centralizar na seleção"><LocateFixed size={14} /></button>}
            <button type="button" onClick={resetLayout} aria-label="Reorganizar" title="Reorganizar (desfaz arrastos)"><RotateCcw size={14} /></button>
          </div>
        </Panel>
      </ReactFlow>
      )}

      {selection && <Inspector model={model} pro={pro} people={roster} selection={selection} onSelect={(s) => select(s, !people)} onClose={() => select(null)} />}
    </div>
  )
}

// ── Toolbar: busca + lente + camadas ─────────────────────────────────────────

const foldText = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Busca no modo profissional: empresas, setores e pessoas carregadas. */
function searchPro(pro: ProModel, query: string, limit = 8) {
  const q = foldText(query.trim())
  if (!q) return []
  const hits: { selection: MapSelection; label: string; detail: string; tone: string; rank: number }[] = []
  for (const s of pro.sectors) {
    if (foldText(s.label).includes(q)) hits.push({ selection: { kind: 'sector', key: s.key }, label: s.label, detail: `setor · ${s.known} conhecidos`, tone: SECTOR_TONES[s.key], rank: 0 })
    for (const c of s.companies) {
      const i = foldText(c.name).indexOf(q)
      if (i >= 0) hits.push({ selection: { kind: 'company', key: c.key }, label: c.name, detail: `${c.people} pessoas`, tone: SECTOR_TONES[s.key], rank: i === 0 ? 0 : 2 })
    }
  }
  for (const p of Object.values(pro.people)) {
    const i = foldText(p.name).indexOf(q)
    if (i >= 0) hits.push({ selection: { kind: 'person', id: p.id }, label: p.name, detail: [p.position, p.company].filter(Boolean).join(' · ').slice(0, 40), tone: '#5B6168', rank: i === 0 ? 1 : 3 })
  }
  return hits.sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label)).slice(0, limit)
}

/** Busca única: setores, empresas, círculos e pessoas (sem repetir), começo do nome primeiro. */
function searchAll(pro: ProModel, model: MapModel, query: string, limit = 10) {
  const kind = { sector: 'setor', company: 'empresa', circle: 'círculo', person: 'pessoa' } as const
  const keyOf = (s: MapSelection) => (s.kind === 'person' ? `p:${s.id}` : `${s.kind}:${s.key}`)
  const seen = new Set<string>()
  const out: { selection: MapSelection; label: string; detail: string; tone: string }[] = []
  // empresas/setores do profissional; círculos e pessoas do social (tem todo mundo, com camada)
  const pros = searchPro(pro, query, 40).filter((h) => h.selection.kind !== 'person')
  const social = searchMap(model, query, 40)
  const q = foldText(query.trim())
  const starts = (label: string) => foldText(label).startsWith(q)
  const all = [...pros, ...social].sort((a, b) => Number(starts(b.label)) - Number(starts(a.label)))
  for (const h of all) {
    const k = keyOf(h.selection)
    if (seen.has(k)) continue
    seen.add(k)
    // círculos já vêm com "círculo ·" / "comunidade ·" no detalhe
    out.push({ ...h, detail: h.selection.kind === 'circle' ? h.detail : `${kind[h.selection.kind]} · ${h.detail}` })
    if (out.length >= limit) break
  }
  return out
}

function Toolbar({ model, pro, hasPro, options, onOptions, hiddenCircles, onJump }: {
  model: MapModel; pro: ProModel; hasPro: boolean; options: MapOptions; onOptions: (o: MapOptions) => void; hiddenCircles: number; onJump: (s: MapSelection) => void
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const isPro = options.mode === 'pro'
  const hits = useMemo(() => searchAll(pro, model, query), [pro, model, query])
  const choose = (i: number) => {
    const hit = hits[i]
    if (!hit) return
    onJump(hit.selection)
    setOpen(false)
  }

  return (
    <div className="map-toolbar">
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-metal-600" />
        <input
          className="field w-72 !pl-9 !text-[14px] shadow-panel"
          placeholder="Achar pessoa, empresa ou círculo"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0) }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, hits.length - 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
            else if (e.key === 'Enter') choose(active)
            else if (e.key === 'Escape') { setOpen(false); (e.target as HTMLInputElement).blur() }
          }}
          aria-label="Buscar no mapa"
        />
        {query && (
          <button type="button" className="absolute top-1/2 right-3 -translate-y-1/2 text-metal-600 hover:text-ink" onClick={() => setQuery('')} aria-label="Limpar"><X size={13} /></button>
        )}
        {open && query.trim() && (
          <div className="map-search-results" role="listbox">
            {hits.length === 0 ? (
              <div className="label px-3 py-2.5">nada com “{query.trim()}” no mapa</div>
            ) : hits.map((h, i) => (
              <button key={`${h.selection.kind}:${'id' in h.selection ? h.selection.id : h.selection.key}`} type="button" role="option" aria-selected={i === active}
                className={`map-search-hit ${i === active ? 'is-active' : ''}`} onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={() => choose(i)}>
                <span className="size-2 shrink-0 rounded-pill" style={{ background: h.tone }} />
                <span className="min-w-0 flex-1 truncate text-ink">{h.label}</span>
                <span className="label !text-[11px]">{h.detail}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <GlidePillTabs ariaLabel="Mapa ou lista" value={options.view} onChange={(view) => onOptions({ ...options, view })}
        options={[{ key: 'mapa', label: <><Network size={13} />Mapa</> }, { key: 'lista', label: <><List size={13} />Lista</> }]} />

      {/* Pessoas é a visão expandida do Social: a opção só aparece no seletor quando o Social está aberto */}
      <GlidePillTabs ariaLabel="Visão" value={options.mode} onChange={(mode) => onOptions({ ...options, mode })}
        options={[
          ...(hasPro ? [{ key: 'pro' as const, label: 'Profissional', title: 'Setores, empresas e decisores' }] : []),
          { key: 'social', label: 'Social', title: 'Seus círculos, com cartões de quem mais importa' },
          ...(options.mode === 'pro' ? [] : [{ key: 'pessoas' as const, label: 'Expandida', title: 'Todo mundo, em grupos ligados a você' }]),
        ]} />


      {hiddenCircles > 0 && <span className="label self-center !text-[11px]">+{hiddenCircles} {isPro ? 'setores' : 'círculos'} fora</span>}
    </div>
  )
}

// ── Legenda ──────────────────────────────────────────────────────────────────

const LEGEND_KEY = 'kith.map.legend'

function Legend() {
  const [open, setOpenState] = useState(false)
  useEffect(() => {
    try { setOpenState(localStorage.getItem(LEGEND_KEY) === 'open') } catch { /* ignora */ }
  }, [])
  const setOpen = (v: boolean) => {
    setOpenState(v)
    try { localStorage.setItem(LEGEND_KEY, v ? 'open' : 'closed') } catch { /* ignora */ }
  }
  return (
    <div className={`map-legend ${open ? 'is-open' : ''}`}>
      <button type="button" className="map-legend-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        como ler {open ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
      </button>
      {open && (
        <div className="space-y-2 px-4 pb-4">
          <div className="flex items-center gap-3"><span className="map-avatar !size-5 !text-[8px]" data-tier="proximo">AB</span>próximo: você marcou proximidade “Próximo”</div>
          <div className="flex items-center gap-3"><span className="map-avatar !size-5 !text-[8px]" data-tier="conhecido">AB</span>conhecido: você marcou “Conhecido”</div>
          <div className="flex items-center gap-3"><span className="map-avatar !size-5 !text-[8px]" data-tier="periferia">AB</span>distante ou sem proximidade marcada</div>
          <div className="flex items-center gap-3">
            <svg width="30" height="8" aria-hidden><line x1="1" y1="4" x2="29" y2="4" className="map-legend-line" /></svg>seu círculo
          </div>
          <div className="flex items-center gap-3">
            <svg width="30" height="8" aria-hidden><line x1="1" y1="4" x2="29" y2="4" className="map-legend-line map-legend-line--bridge" /></svg>ponte: também está naquele círculo
          </div>
          <div className="label !text-[11px] pt-1">profissional: setor → empresa → pessoas, pelo que está na ficha</div>
          <div className="label !text-[11px]">social: os círculos que você deu a cada pessoa; estar no mesmo círculo não quer dizer que elas se conhecem</div>
          <div className="label !text-[11px]">passe o mouse pra rastrear · clique pra abrir · arraste pra reorganizar</div>
        </div>
      )}
    </div>
  )
}
