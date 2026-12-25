'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { geoGraticule10, geoInterpolate, geoNaturalEarth1, geoPath } from 'd3-geo'
import type { LineString } from 'geojson'
import { feature } from 'topojson-client'
import type { Topology } from 'topojson-specification'
import landTopology from 'world-atlas/land-110m.json'
import { useLocale } from './Localized'
import type { DisplayFlight } from './FlightBoard'
import type { Airport } from '@/lib/flights/types'
import { landingAirport, routeKey } from '@/lib/flights/souvenirs'

const land = feature(landTopology as unknown as Topology, landTopology.objects.land as never)
const projection = geoNaturalEarth1()
  .rotate([-140, 0])
  .fitExtent(
    [
      [0, 0],
      [1000, 520],
    ],
    land,
  )
const path = geoPath(projection)
const landPath = path(land) || ''
const gridPath = path(geoGraticule10()) || ''
type Camera = { x: number; y: number; width: number }
type Selection = { airport?: string; route?: string }
type Props = {
  flights: DisplayFlight[]
  airports: Airport[]
  airportName: (code: string) => string
  compact?: boolean
  onSelect: (value: Selection) => void
  airport?: string
  route?: string
}

export default function FlightAtlas({
  flights,
  airports,
  airportName,
  compact = false,
  onSelect,
  airport,
  route,
}: Props) {
  const locale = useLocale()
  const zh = locale === 'zh-CN'
  const container = useRef<HTMLDivElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ width: 800, ratio: 1.8 })
  const { ratio } = size
  const [hover, setHover] = useState<Selection>({})
  const id = useId().replaceAll(':', '')
  const geometry = useMemo(() => {
    const lookup = new Map(airports.map((a) => [a.iata, a]))
    const nodes = new Map<string, { airport: Airport; point: [number, number]; count: number }>()
    const routes = new Map<
      string,
      { key: string; from: string; to: string; count: number; d: string; bounds: [number, number][] }
    >()
    for (const f of flights) {
      const a = lookup.get(f.from),
        b = lookup.get(landingAirport(f))
      if (!a || !b || ![a.latitude, a.longitude, b.latitude, b.longitude].every(Number.isFinite)) continue
      for (const entry of [a, b]) {
        const node = nodes.get(entry.iata)
        if (node) node.count++
        else {
          const point = projection([entry.longitude, entry.latitude])
          if (point) nodes.set(entry.iata, { airport: entry, point, count: 1 })
        }
      }
      if (a.iata === b.iata) continue
      const key = routeKey(f),
        existing = routes.get(key)
      if (existing) {
        existing.count++
        continue
      }
      const interpolate = geoInterpolate([a.longitude, a.latitude], [b.longitude, b.latitude])
      const line: LineString = {
        type: 'LineString',
        coordinates: Array.from({ length: 65 }, (_, i) => interpolate(i / 64)),
      }
      routes.set(key, { key, from: a.iata, to: b.iata, count: 1, d: path(line) || '', bounds: path.bounds(line) })
    }
    return {
      nodes: [...nodes.values()].sort((a, b) => b.count - a.count),
      routes: [...routes.values()].sort((a, b) => a.count - b.count),
    }
  }, [flights, airports])
  useEffect(() => {
    if (!container.current) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.height)
        setSize({ width: entry.contentRect.width, ratio: entry.contentRect.width / entry.contentRect.height })
    })
    observer.observe(container.current)
    return () => observer.disconnect()
  }, [])
  const target = useMemo<Camera>(() => {
    const edges = geometry.routes.filter((r) =>
      route ? r.key === route : !airport || r.from === airport || r.to === airport,
    )
    const points = edges.length ? edges.flatMap((r) => r.bounds) : geometry.nodes.map((n) => n.point)
    if (!points.length) return { x: 0, y: 0, width: 1000 }
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1])
    const minX = Math.min(...xs),
      maxX = Math.max(...xs),
      minY = Math.min(...ys),
      maxY = Math.max(...ys)
    // Reserve space above the fit bounds for the mobile map controls and airport labels.
    const mobile = size.width < 600
    const padding = mobile ? 1.66 : 1.32
    const width = Math.min(1250, Math.max(50, (maxX - minX) * 1.27, (maxY - minY) * ratio * padding))
    return {
      x: (minX + maxX - width) / 2,
      y: (minY + maxY - width / ratio) / 2 - (mobile ? (0.06 * width) / ratio : 0),
      width,
    }
  }, [geometry, ratio, size.width, airport, route])
  const [camera, setCamera] = useState<Camera>(target)
  const cameraRef = useRef(camera)
  const frame = useRef(0)
  const apply = (value: Camera) => {
    cameraRef.current = value
    setCamera(value)
  }
  const cancelAnimation = () => cancelAnimationFrame(frame.current)
  useEffect(() => {
    const from = cameraRef.current,
      start = performance.now()
    if (from.x === target.x && from.y === target.y && from.width === target.width) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const tick = (time: number) => {
      const t = reduced ? 1 : Math.min(1, (time - start) / 650)
      const ease = 1 - Math.pow(1 - t, 3)
      const value = {
        x: from.x + (target.x - from.x) * ease,
        y: from.y + (target.y - from.y) * ease,
        width: from.width + (target.width - from.width) * ease,
      }
      cameraRef.current = value
      setCamera(value)
      if (t < 1) frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame.current)
  }, [target])
  const zoom = (factor: number, px = 0.5, py = 0.5) => {
    cancelAnimation()
    const current = cameraRef.current
    const width = Math.max(40, Math.min(1600, current.width * factor))
    apply({ x: current.x + (current.width - width) * px, y: current.y + ((current.width - width) / ratio) * py, width })
  }
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  useEffect(() => {
    const element = svg.current
    if (!element) return
    const wheel = (event: WheelEvent) => {
      // Ordinary wheel scrolling remains page scrolling; trackpad pinch and modified wheel zoom the map.
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      zoomRef.current(
        Math.exp(event.deltaY * 0.006),
        (event.clientX - rect.left) / rect.width,
        (event.clientY - rect.top) / rect.height,
      )
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [])
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const dragged = useRef(false)
  const unit = camera.width / Math.max(1, size.width)
  const activeAirport = hover.airport || (!hover.route && airport)
  const activeRoute = hover.route || (!hover.airport && route)
  const hasSelection = Boolean(activeAirport || activeRoute)
  const routeActive = (r: (typeof geometry.routes)[number]) =>
    activeRoute ? r.key === activeRoute : activeAirport ? r.from === activeAirport || r.to === activeAirport : true
  const selectable = (r: (typeof geometry.routes)[number]) =>
    route ? route === r.key : !airport || r.from === airport || r.to === airport
  const activeCodes = new Set(geometry.routes.filter(routeActive).flatMap((r) => [r.from, r.to]))
  const labels: [number, number][] = []
  useEffect(() => setHover(current => current.airport || current.route ? {} : current), [airport, route, flights])
  const orderedNodes = [...geometry.nodes].sort(
    (a, b) => Number(b.airport.iata === activeAirport) - Number(a.airport.iata === activeAirport),
  )
  const tooltip = hover.airport
    ? `${hover.airport} · ${airportName(hover.airport)}`
    : hover.route
      ? (() => {
          const r = geometry.routes.find((r) => r.key === hover.route)
          return r ? `${r.from} ↔ ${r.to} · ${r.count} ${zh ? '次飞行' : r.count === 1 ? 'flight' : 'flights'}` : ''
        })()
      : ''
  return (
    <div ref={container} className={`flight-atlas${compact ? ' flight-atlas--compact' : ''}`}>
      <svg
        ref={svg}
        viewBox={`${camera.x} ${camera.y} ${camera.width} ${camera.width / ratio}`}
        aria-label={zh ? '航线地图' : 'Flight atlas'}
        onPointerDown={(event) => {
          cancelAnimation()
          if (!pointers.current.size) dragged.current = false
          pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
        }}
        onPointerMove={(event) => {
          const previous = pointers.current.get(event.pointerId)
          if (!previous) return
          const next = { x: event.clientX, y: event.clientY }
          const dx = next.x - previous.x,
            dy = next.y - previous.y
          if (Math.abs(dx) + Math.abs(dy) > 2) {
            dragged.current = true
            event.currentTarget.setPointerCapture(event.pointerId)
          }
          const other = [...pointers.current.entries()].find(([key]) => key !== event.pointerId)?.[1]
          if (other) {
            const before = Math.hypot(previous.x - other.x, previous.y - other.y),
              after = Math.hypot(next.x - other.x, next.y - other.y)
            const rect = event.currentTarget.getBoundingClientRect()
            if (after && before)
              zoom(
                before / after,
                ((next.x + other.x) / 2 - rect.left) / rect.width,
                ((next.y + other.y) / 2 - rect.top) / rect.height,
              )
          } else {
            const current = cameraRef.current,
              rect = event.currentTarget.getBoundingClientRect()
            apply({
              ...current,
              x: current.x - (dx * current.width) / rect.width,
              y: current.y - (dy * current.width) / rect.width,
            })
          }
          pointers.current.set(event.pointerId, next)
        }}
        onPointerUp={(event) => {
          pointers.current.delete(event.pointerId)
        }}
        onPointerCancel={(event) => {
          pointers.current.delete(event.pointerId)
          dragged.current = true
        }}
        onLostPointerCapture={(event) => pointers.current.delete(event.pointerId)}
        onDoubleClick={(event) => {
          event.preventDefault()
          zoom(0.65)
        }}
      >
        <defs>
          <radialGradient id={`${id}-halo`}>
            <stop stopColor="var(--blue)" stopOpacity=".13" />
            <stop offset="1" stopColor="var(--blue)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path className="flight-atlas__grid" d={gridPath} fill="none" vectorEffect="non-scaling-stroke" />
        <path className="flight-atlas__land" d={landPath} vectorEffect="non-scaling-stroke" />
        {geometry.routes.map((r) => (
          <g key={r.key} className={`flight-atlas__route${routeActive(r) ? ' is-active' : ' is-dimmed'}`}>
            <path
              d={r.d}
              fill="none"
              vectorEffect="non-scaling-stroke"
              strokeWidth={Math.min(3.5, 0.7 + Math.sqrt(r.count) * 0.45)}
            />
            {selectable(r) && (
              <path
                className="flight-atlas__hit"
                d={r.d}
                fill="none"
                strokeWidth="14"
                vectorEffect="non-scaling-stroke"
                role="button"
                tabIndex={0}
                aria-label={`${r.from} ↔ ${r.to}, ${r.count} ${zh ? '次飞行' : r.count === 1 ? 'flight' : 'flights'}`}
                aria-pressed={route === r.key}
                onPointerEnter={() => setHover({ route: r.key })}
                onPointerLeave={() => setHover({})}
                onFocus={(e) => {
                  if (e.currentTarget.matches(':focus-visible')) setHover({ route: r.key })
                }}
                onBlur={() => setHover({})}
                onClick={() => {
                  if (!dragged.current) onSelect(route === r.key ? {} : { route: r.key })
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelect(route === r.key ? {} : { route: r.key })
                  }
                }}
              />
            )}
          </g>
        ))}
        {orderedNodes.map((node) => {
          const { point, airport: a, count } = node
          const selected = activeAirport === a.iata || Boolean(activeRoute && activeCodes.has(a.iata))
          const visible = !hasSelection || selected || activeCodes.has(a.iata)
          const label =
            visible &&
            !labels.some((p) => Math.abs(p[0] - point[0]) < 40 * unit && Math.abs(p[1] - point[1]) < 18 * unit)
          if (label) labels.push(point)
          const radius = (2.5 + Math.min(3, Math.sqrt(count) * 0.3)) * unit
          return (
            <g
              key={a.iata}
              className={`flight-atlas__node${selected ? ' is-selected' : ''}${visible ? '' : ' is-dimmed'}`}
              transform={`translate(${point[0]},${point[1]})`}
            >
              {selected && <circle r={24 * unit} fill={`url(#${id}-halo)`} />}
              <circle className="flight-atlas__dot" r={radius} />
              {label && (
                <text
                  textAnchor={point[0] > camera.x + camera.width - 40 * unit ? 'end' : 'start'}
                  x={(point[0] > camera.x + camera.width - 40 * unit ? -8 : 8) * unit}
                  y={-8 * unit}
                  fontSize={11 * unit}
                  strokeWidth={3 * unit}
                >
                  {a.iata}
                </text>
              )}
              <circle
                className="flight-atlas__node-hit"
                r={Math.max(12 * unit, radius)}
                role="button"
                tabIndex={0}
                aria-label={`${a.iata} · ${airportName(a.iata)}, ${count} ${zh ? '次飞行' : count === 1 ? 'flight' : 'flights'}`}
                aria-pressed={airport === a.iata}
                onPointerEnter={() => setHover({ airport: a.iata })}
                onPointerLeave={() => setHover({})}
                onFocus={(e) => {
                  if (e.currentTarget.matches(':focus-visible')) setHover({ airport: a.iata })
                }}
                onBlur={() => setHover({})}
                onClick={() => {
                  if (!dragged.current) onSelect(airport === a.iata ? {} : { airport: a.iata })
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelect(airport === a.iata ? {} : { airport: a.iata })
                  }
                }}
              />
            </g>
          )
        })}
      </svg>
      <div className="flight-atlas__controls">
        <button type="button" aria-label={zh ? '放大' : 'Zoom in'} onClick={() => zoom(0.75)}>
          +
        </button>
        <button type="button" aria-label={zh ? '缩小' : 'Zoom out'} onClick={() => zoom(1.333)}>
          −
        </button>
        <button
          type="button"
          aria-label={zh ? '适合地图' : 'Fit map'}
          onClick={() => {
            cancelAnimation()
            apply(target)
          }}
        >
          ⌖
        </button>
      </div>
      {(airport || route) && (
        <button type="button" className="flight-atlas__clear" onClick={() => onSelect({})}>
          {airport || route?.replace('–', ' ↔ ')} <span aria-hidden="true">×</span>
          <span className="flight-atlas__sr">{zh ? '清除筛选' : 'Clear selection'}</span>
        </button>
      )}
      {tooltip && (
        <div className="flight-atlas__tooltip" role="status">
          {tooltip}
        </div>
      )}
      {!geometry.nodes.length && <div className="flight-atlas__empty">{zh ? '暂无航线' : 'No routes'}</div>}
      <div className="flight-atlas__scale" aria-hidden="true">
        <i />
        {zh ? '航迹' : 'FLIGHT NETWORK'}
      </div>
    </div>
  )
}
