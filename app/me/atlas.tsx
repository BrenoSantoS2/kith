'use client'
// Atlas: mapa-múndi com as pessoas agrupadas por lugar (fotos empilhadas + contagem).
// Tiles do OpenFreeMap (sem chave); os pontos e fotos nunca saem da máquina.
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef } from 'react'
import Supercluster, { type ClusterProperties } from 'supercluster'
import { initials } from '@/lib/initials'
import type { AtlasPerson } from '@/lib/profile'

const STYLE = 'https://tiles.openfreemap.org/styles/positron'
maplibregl.setWorkerUrl('/api/maplibre-worker')
type Props = { id: number; name: string; photoId: number | null; tier: string; weight: number; sub: string }

function avatar(p: Props, size: number) {
  const el = document.createElement('span')
  el.className = 'kp-pin__face'
  el.style.width = el.style.height = `${size}px`
  el.dataset.tier = p.tier
  if (p.photoId) {
    const img = document.createElement('img')
    img.src = `/api/photo/${p.photoId}`
    img.alt = ''
    img.loading = 'lazy'
    el.append(img)
  } else {
    el.textContent = initials(p.name)
    el.style.fontSize = `${Math.round(size * 0.36)}px`
  }
  return el
}

export default function Atlas({ people, focusKey }: { people: AtlasPerson[]; focusKey: string }) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const index = useRef<Supercluster<Props> | null>(null)
  const markers = useRef<maplibregl.Marker[]>([])
  const popup = useRef<maplibregl.Popup | null>(null)
  const fitted = useRef(false)

  const render = () => {
    const m = map.current
    const idx = index.current
    if (!m || !idx) return
    for (const mk of markers.current) mk.remove()
    markers.current = []
    const z = Math.round(m.getZoom())
    for (const f of idx.getClusters([-180, -85, 180, 85], z)) {
      const [lng, lat] = f.geometry.coordinates
      const el = document.createElement('button')
      el.type = 'button'
      el.className = 'kp-pin'
      const cp = 'cluster' in f.properties && f.properties.cluster ? (f.properties as ClusterProperties) : null
      const isCluster = !!cp
      const count = cp ? cp.point_count : 1
      const faces = cp
        ? idx.getLeaves(cp.cluster_id, Infinity).map((l) => l.properties).sort((a, b) => Number(!!b.photoId) - Number(!!a.photoId) || b.weight - a.weight).slice(0, 3)
        : [f.properties as Props]
      const stack = document.createElement('span')
      stack.className = 'kp-pin__stack'
      faces.forEach((p) => stack.append(avatar(p, count > 1 ? 34 : 38)))
      el.append(stack)
      if (count > 1) {
        const badge = document.createElement('span')
        badge.className = 'kp-pin__count'
        badge.textContent = count.toLocaleString('pt-BR')
        el.append(badge)
      }
      el.addEventListener('click', (e) => {
        e.stopPropagation()
        if (cp) {
          const id = cp.cluster_id
          const next = Math.min(idx.getClusterExpansionZoom(id), 16)
          // todos no mesmo ponto (mesmo DDD): não adianta dar zoom, mostra a lista
          if (next > 14 || Math.round(m.getZoom()) >= 14) return showList(idx.getLeaves(id, 12).map((l) => l.properties), count, [lng, lat])
          m.easeTo({ center: [lng, lat], zoom: next })
        } else showList([f.properties as Props], 1, [lng, lat])
      })
      markers.current.push(new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([lng, lat]).addTo(m))
    }
  }

  const showList = (ps: Props[], total: number, at: [number, number]) => {
    const m = map.current
    if (!m) return
    popup.current?.remove()
    const wrap = document.createElement('div')
    wrap.className = 'kp-pop'
    for (const p of ps.sort((a, b) => b.weight - a.weight)) {
      const a = document.createElement('a')
      a.href = `/contacts/${p.id}`
      a.append(avatar(p, 28))
      const t = document.createElement('span')
      t.innerHTML = '<b></b><small></small>'
      t.querySelector('b')!.textContent = p.name
      t.querySelector('small')!.textContent = p.sub
      a.append(t)
      wrap.append(a)
    }
    if (total > ps.length) {
      const more = document.createElement('p')
      more.textContent = `+ ${(total - ps.length).toLocaleString('pt-BR')} na lista abaixo`
      wrap.append(more)
    }
    popup.current = new maplibregl.Popup({ offset: 22, maxWidth: '300px', focusAfterOpen: false }).setLngLat(at).setDOMContent(wrap).addTo(m)
  }

  // mapa: cria uma vez
  useEffect(() => {
    if (!box.current) return
    const m = new maplibregl.Map({ container: box.current, style: STYLE, center: [-30, 5], zoom: 1.2, minZoom: 0.8, attributionControl: { compact: true }, renderWorldCopies: false })
    m.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'bottom-right')
    m.addControl(new maplibregl.FullscreenControl(), 'top-left')
    m.on('moveend', render)
    m.on('load', () => {
      // positron é todo cinza: água azul clara e terra quente, mais legível (estilo mapa do iPhone); no escuro, tons escuros
      const dark = document.documentElement.dataset.theme === 'dark'
      for (const l of m.getStyle().layers ?? []) {
        if (l.type === 'fill' && /water/.test(l.id)) m.setPaintProperty(l.id, 'fill-color', dark ? '#1B2730' : '#CFE4EE')
        if (l.type === 'background') m.setPaintProperty(l.id, 'background-color', dark ? '#1A1C1E' : '#F3F1EC')
        if (l.type === 'fill' && /park|wood|landcover/.test(l.id)) m.setPaintProperty(l.id, 'fill-color', dark ? '#1E2620' : '#E3ECD9')
        if (dark && l.type === 'line') m.setPaintProperty(l.id, 'line-color', '#2C3034')
        if (dark && l.type === 'symbol') m.setPaintProperty(l.id, 'text-color', '#8A9096')
        if (dark && l.type === 'symbol') m.setPaintProperty(l.id, 'text-halo-color', '#1A1C1E')
      }
      render()
    })
    map.current = m
    return () => { m.remove(); map.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // pontos: refaz o índice quando o filtro muda e enquadra
  useEffect(() => {
    const idx = new Supercluster<Props>({ radius: 64, maxZoom: 16 })
    idx.load(people.map((p) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [p.place!.lng, p.place!.lat] },
      properties: { id: p.id, name: p.name, photoId: p.photoId, tier: p.tier, weight: (p.tier === 'proximo' ? 1e6 : 0) + p.msgTotal, sub: [p.position, p.company].filter(Boolean).join(' · ') || p.place!.city },
    })))
    index.current = idx
    popup.current?.remove()
    const m = map.current
    if (!m) return
    if (people.length) {
      const b = new maplibregl.LngLatBounds()
      for (const p of people) b.extend([p.place!.lng, p.place!.lat])
      const single = b.getNorth() - b.getSouth() < 0.5 && b.getEast() - b.getWest() < 0.5
      const first = !fitted.current
      fitted.current = true
      if (single) m.flyTo({ center: b.getCenter(), zoom: 9, animate: !first })
      else m.fitBounds(b, { padding: 70, maxZoom: 6, animate: !first })
    }
    if (m.isStyleLoaded()) render()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people, focusKey])

  return <div ref={box} className="kp-map" />
}
