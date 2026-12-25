'use client'

import { drawTraffic, globe, phaseAt } from './Orbit'
import { useEffect, useRef } from 'react'
import { geoEquirectangular, geoOrthographic, geoPath, geoGraticule10 } from 'd3-geo'
import { feature } from 'topojson-client'
import land from 'world-atlas/land-110m.json'
import type { GeometryCollection, Topology } from 'topojson-specification'

const landTopology = land as unknown as Topology<{ land: GeometryCollection }>

const radians = Math.PI / 180
const grid = geoGraticule10()
let dots: Float32Array | undefined

function landDots() {
  const map = document.createElement('canvas')
  map.width = 1440
  map.height = 720
  const ctx = map.getContext('2d')
  if (!ctx) return new Float32Array()
  const flat = geoEquirectangular()
    .scale(720 / Math.PI)
    .translate([720, 360])
  ctx.beginPath()
  geoPath(flat, ctx)(feature(landTopology, landTopology.objects.land))
  ctx.fill()
  const mask = ctx.getImageData(0, 0, 1440, 720).data
  const points = []
  // Even surface spacing keeps the dots from bunching together at the poles.
  for (let lat = -24; lat < 90; lat += 0.84) {
    const ring = Math.cos(lat * radians)
    const count = Math.round((360 * ring) / 0.84)
    for (let i = 0; i < count; i++) {
      const lng = ((i + 0.5) * 360) / count - 180
      const offset = Math.floor(360 - lat * 4) * 1440 + Math.floor(720 + lng * 4)
      if (mask[offset * 4 + 3] < 128) continue
      points.push(ring * Math.cos(lng * radians), ring * Math.sin(lng * radians), Math.sin(lat * radians))
    }
  }
  return new Float32Array(points)
}

export default function Horizon() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const context = element.getContext('2d')
    if (!context) return
    const surface: HTMLCanvasElement = element
    const ctx: CanvasRenderingContext2D = context
    const { radius: r, cx, cy } = globe
    const tilt = globe.tilt * radians,
      roll = globe.roll * radians
    const st = Math.sin(tilt),
      ct = Math.cos(tilt),
      sr = Math.sin(roll),
      cr = Math.cos(roll)
    const sphere = geoOrthographic().translate([cx, cy]).scale(r)
    const gridPath = geoPath(sphere, ctx)
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let visible = false,
      frame = 0,
      last = 0,
      elapsed = 0
    let glow: CanvasGradient | undefined, shade: CanvasGradient | undefined

    function paint() {
      if (!visible || !shade || !glow) return
      const points = (dots ??= landDots())
      ctx.clearRect(-240, 0, 960, 172)
      const seconds = motion.matches ? 0 : elapsed / 1000
      const phase = phaseAt(seconds)
      sphere.rotate([phase, globe.tilt, globe.roll])
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, 2 * Math.PI)
      ctx.fill()
      const s = Math.sin(phase * radians),
        c = Math.cos(phase * radians)
      ctx.fillStyle = 'rgba(182,220,255,.86)'
      ctx.beginPath()
      for (let i = 0; i < points.length; i += 3) {
        const x = points[i] * c - points[i + 1] * s,
          y = points[i] * s + points[i + 1] * c,
          z = points[i + 2]
        const depth = x * ct - z * st
        if (depth <= 0) continue
        const north = x * st + z * ct
        const py = cy - r * (y * sr + north * cr)
        if (py > 174 || py < 0) continue
        const px = cx + r * (y * cr - north * sr)
        const size = Math.min(1.1, Math.sqrt(depth) * 1.42)
        ctx.moveTo(px + size, py)
        ctx.arc(px, py, size, 0, Math.PI * 2)
      }
      ctx.fill()
      ctx.beginPath()
      gridPath(grid)
      ctx.strokeStyle = 'rgba(186,223,255,.34)'
      ctx.lineWidth = 0.5
      ctx.stroke()
      ctx.fillStyle = shade
      ctx.fillRect(-240, 0, 960, 172)
      drawTraffic(ctx, seconds, sphere)
    }
    function resize() {
      if (!visible) return
      const { width, height } = surface.getBoundingClientRect()
      const scale = Math.min(Math.max(width / 480, height / 172), height / 170) * devicePixelRatio
      if (!scale) return
      surface.width = Math.round(width * devicePixelRatio)
      surface.height = Math.round(height * devicePixelRatio)
      ctx.setTransform(scale, 0, 0, scale, surface.width / 2 - 240 * scale, 0)
      glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
      glow.addColorStop(0, '#03060b')
      glow.addColorStop(Math.max(0.01, 1 - 100 / r), '#061225')
      glow.addColorStop(1 - 22 / r, '#163e6b')
      glow.addColorStop(1 - 4 / r, '#438acc')
      glow.addColorStop(1, '#c8eeff')
      shade = ctx.createLinearGradient(0, 0, 0, 172)
      shade.addColorStop(0.05, 'rgba(3,6,11,0)')
      shade.addColorStop(0.86, '#03060b')
      paint()
    }
    function tick(now: number) {
      if (!last) last = now
      if (now - last >= 1000 / 30 - 1) {
        const dt = Math.min(80, now - last)
        elapsed += dt
        last = now
        paint()
      }
      frame = requestAnimationFrame(tick)
    }
    function sync() {
      cancelAnimationFrame(frame)
      last = 0
      if (motion.matches) paint()
      if (visible && !document.hidden && !motion.matches) frame = requestAnimationFrame(tick)
    }
    const viewport = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false
      if (visible) resize()
      sync()
    })
    const box = new ResizeObserver(resize)
    viewport.observe(surface)
    box.observe(surface)
    document.addEventListener('visibilitychange', sync)
    motion.addEventListener('change', sync)
    return () => {
      cancelAnimationFrame(frame)
      viewport.disconnect()
      box.disconnect()
      document.removeEventListener('visibilitychange', sync)
      motion.removeEventListener('change', sync)
    }
  }, [])
  return <canvas className="horizon" ref={ref} aria-hidden="true" />
}
