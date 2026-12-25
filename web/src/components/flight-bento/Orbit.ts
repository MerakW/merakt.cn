import { geoDistance, geoInterpolate, geoOrthographic, type GeoProjection } from 'd3-geo'

const jetOutline =
  'M13 0Q12 -1.5 8 -1.5H3L-4 -10.2L-6.4 -10.5L-3.2 -1.5L-8.6 -1L-11 -3.5L-12.5 -3.5L-11.5 0L-12.5 3.5L-11 3.5L-8.6 1L-3.2 1.5L-6.4 10.5L-4 10.2L3 1.5H8Q12 1.5 13 0Z'
let jet: Path2D | undefined

const DEG = Math.PI / 180
const RAD = 180 / Math.PI
const clamp = (v: number) => Math.max(0, Math.min(1, v))
const ease = (v: number) => clamp(v) ** 2 * (3 - 2 * clamp(v))
const easeOut = (v: number) => 1 - (1 - clamp(v)) ** 3

type Point = [number, number]
type RouteDef = { from: Point; to: Point; altitude: number; duration: number; size: number; domestic?: boolean }

/**
 * Curated real-world land airport-to-airport routes distributed across all longitudes
 * so every visible horizon phase has authentic land departures and touchdowns.
 */
const ROUTES: RouteDef[] = [
  // Mainland China domestic routes (往返随机)
  { from: [116.59, 40.08], to: [121.34, 31.2], altitude: 13, duration: 5.8, size: 0.96, domestic: true }, // PEK <-> SHA (京沪)
  { from: [116.59, 40.08], to: [120.43, 30.23], altitude: 14, duration: 5.9, size: 0.98, domestic: true }, // PEK <-> HGH (京杭)
  { from: [120.43, 30.23], to: [113.3, 23.39], altitude: 13, duration: 5.8, size: 0.96, domestic: true }, // HGH <-> CAN (杭广)
  { from: [116.59, 40.08], to: [108.75, 34.45], altitude: 12, duration: 5.6, size: 0.92, domestic: true }, // PEK <-> XIY (京-西安)
  { from: [121.34, 31.2], to: [108.75, 34.45], altitude: 14, duration: 6.0, size: 0.94, domestic: true }, // SHA <-> XIY (沪-西安)
  // East Asia & Asia-Pacific
  { from: [120.43, 30.23], to: [140.39, 35.77], altitude: 16, duration: 7.2, size: 1.0 }, // HGH -> NRT
  { from: [116.59, 40.08], to: [103.99, 1.36], altitude: 22, duration: 7.6, size: 0.92 }, // PEK -> SIN
  { from: [126.44, 37.46], to: [113.92, 22.31], altitude: 18, duration: 6.8, size: 0.88 }, // ICN -> HKG
  { from: [103.95, 30.58], to: [135.24, 34.43], altitude: 20, duration: 7.2, size: 0.95 }, // CTU -> KIX
  { from: [100.75, 13.69], to: [140.39, 35.77], altitude: 24, duration: 7.6, size: 0.94 }, // BKK -> NRT
  { from: [113.92, 22.31], to: [141.69, 42.78], altitude: 21, duration: 7.4, size: 0.9 }, // HKG -> CTS
  // Middle East & South / Central Asia
  { from: [55.36, 25.25], to: [100.75, 13.69], altitude: 24, duration: 7.6, size: 0.94 }, // DXB -> BKK
  { from: [51.61, 25.27], to: [116.59, 40.08], altitude: 25, duration: 7.8, size: 0.92 }, // DOH -> PEK
  { from: [28.75, 41.28], to: [77.1, 28.56], altitude: 22, duration: 7.4, size: 0.94 }, // IST -> DEL
  { from: [77.1, 28.56], to: [120.43, 30.23], altitude: 23, duration: 7.5, size: 0.92 }, // DEL -> HGH
  // Europe (long-haul sweeping arcs, no short regional hops)
  { from: [-0.45, 51.47], to: [55.36, 25.25], altitude: 24, duration: 7.6, size: 0.96 }, // LHR -> DXB
  { from: [-9.13, 38.77], to: [28.75, 41.28], altitude: 20, duration: 7.2, size: 0.92 }, // LIS -> IST
  { from: [8.57, 50.03], to: [77.1, 28.56], altitude: 25, duration: 7.8, size: 0.92 }, // FRA -> DEL
  { from: [-0.45, 51.47], to: [31.41, 30.12], altitude: 21, duration: 7.2, size: 0.94 }, // LHR -> CAI
  { from: [-3.57, 40.47], to: [51.61, 25.27], altitude: 24, duration: 7.6, size: 0.92 }, // MAD -> DOH
  { from: [2.55, 49.01], to: [55.36, 25.25], altitude: 23, duration: 7.5, size: 0.92 }, // CDG -> DXB
  // Trans-Atlantic & North America
  { from: [-73.78, 40.64], to: [-0.45, 51.47], altitude: 26, duration: 7.8, size: 0.98 }, // JFK -> LHR
  { from: [-79.63, 43.68], to: [12.24, 41.8], altitude: 26, duration: 7.8, size: 0.94 }, // YYZ -> FCO
  { from: [-118.41, 33.94], to: [-73.78, 40.64], altitude: 23, duration: 7.4, size: 1.0 }, // LAX -> JFK
  { from: [-122.38, 37.62], to: [-80.29, 25.8], altitude: 23, duration: 7.4, size: 0.94 }, // SFO -> MIA
  { from: [-123.18, 49.19], to: [-73.78, 40.64], altitude: 22, duration: 7.3, size: 0.92 }, // YVR -> JFK
  // Trans-Pacific (real island/continental hubs)
  { from: [140.39, 35.77], to: [-157.92, 21.32], altitude: 26, duration: 7.8, size: 0.94 }, // NRT -> HNL
  { from: [-157.92, 21.32], to: [-122.38, 37.62], altitude: 22, duration: 7.4, size: 0.94 }, // HNL -> SFO
]

const interval = 5.55
const trailDuration = 1.85
const landingFade = 0.4
const rippleDuration = 1.65

export const globe = { radius: 304, cx: 240, cy: 336, tilt: 15, roll: -17 }
const { radius, cx, cy, tilt, roll } = globe
export const phaseAt = (seconds: number) => -119 - (seconds % 80) * 4.5

const interpolators = ROUTES.map(r => geoInterpolate(r.from, r.to))
const probe = geoOrthographic().translate([cx, cy]).scale(radius)

type SlotAssignment = { routeIndex: number; reversed: boolean }
const slotCache = new Map<number, SlotAssignment>()

/** Current sub-observer geographic center of the orthographic globe */
function globeCenter(sphere: GeoProjection): Point {
  const [rotLng, rotLat] = sphere.rotate()
  return [-rotLng, -rotLat]
}

/**
 * Returns front-hemisphere visibility (0 = on far side / hidden behind limb, 1 = fully visible).
 * Smoothly fades over the last ~6° before the horizon so arcs and ripples vanish cleanly over the limb.
 */
function frontVisibility(coord: Point, center: Point, liftRatio = 0): number {
  const maxAngle = Math.PI / 2 + Math.acos(1 / (1 + Math.max(0, liftRatio)))
  const dist = geoDistance(center, coord)
  if (dist >= maxAngle) return 0
  const fadeBand = 0.11 // ~6.3° near limb
  return clamp((maxAngle - dist) / fadeBand)
}

/**
 * Compute a point on the 3D sphere at geodesic angular distance `angRad` and bearing `bearingRad`
 * from `[lngDeg, latDeg]`. Guarantees ripples wrap around the true 3D curvature of the Earth.
 */
function sphericalOffset(origin: Point, angRad: number, bearingRad: number): Point {
  const lat1 = origin[1] * DEG
  const lng1 = origin[0] * DEG
  const sinLat1 = Math.sin(lat1)
  const cosLat1 = Math.cos(lat1)
  const sinD = Math.sin(angRad)
  const cosD = Math.cos(angRad)

  const sinLat2 = sinLat1 * cosD + cosLat1 * sinD * Math.cos(bearingRad)
  const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)))
  const y = Math.sin(bearingRad) * sinD * cosLat1
  const x = cosD - sinLat1 * sinLat2
  const lng2 = lng1 + Math.atan2(y, x)
  return [lng2 * RAD, lat2 * RAD]
}

function projectAt(coord: Point, atSeconds: number): { pos: Point; dist: number } | null {
  const phase = phaseAt(atSeconds)
  probe.rotate([phase, tilt, roll])
  const dist = geoDistance([-phase, -tilt], coord)
  if (dist > Math.PI / 2 - 0.14) return null
  const pos = probe(coord)
  if (!pos) return null
  return { pos: [pos[0], pos[1]], dist }
}

/**
 * Pick a real long-haul land-to-land route whose departure, midpoint, AND arrival all sit cleanly
 * on the front hemisphere inside the visible horizon window during this slot's flight.
 */
function routeForSlot(slot: number): SlotAssignment {
  const cached = slotCache.get(slot)
  if (cached) return cached

  const prev = slot > 0 ? slotCache.get(slot - 1) : undefined
  const launch = slot * interval - 3
  let bestScore = -Infinity
  let best: SlotAssignment = { routeIndex: ((slot % ROUTES.length) + ROUTES.length) % ROUTES.length, reversed: false }

  for (let idx = 0; idx < ROUTES.length; idx++) {
    const route = ROUTES[idx]
    const interp = interpolators[idx]
    for (const reversed of [false, true]) {
      const from = reversed ? route.to : route.from
      const to = reversed ? route.from : route.to
      const dep = projectAt(from, launch)
      const mid = projectAt(interp(0.5), launch + route.duration * 0.5)
      const arr = projectAt(to, launch + route.duration)
      if (!dep || !mid || !arr) continue

      const [x1, y1] = dep.pos
      const [x2, y2] = arr.pos
      if (x1 < 32 || x1 > 448 || y1 < 16 || y1 > 152) continue
      if (x2 < 38 || x2 > 442 || y2 < 18 || y2 > 146) continue
      const span = Math.hypot(x2 - x1, y2 - y1)
      const minSpan = route.domestic ? 36 : 115
      if (span < minSpan || span > 380) continue

      const centerBias =
        1 - (Math.abs((x1 + x2) / 2 - 240) / 220) * 0.5 - (Math.abs((y1 + y2) / 2 - 78) / 80) * 0.4
      const domesticBoost = route.domestic ? 0.45 : 0
      const samePenalty = prev && prev.routeIndex === idx ? -0.9 : 0
      // Randomized round-trip direction & route variety per slot
      const hashJitter = (((slot * 2654435761 + idx * 97 + (reversed ? 31 : 0)) >>> 0) % 100) / 180
      const score = centerBias + span / 360 + domesticBoost + samePenalty + hashJitter
      if (score > bestScore) {
        bestScore = score
        best = { routeIndex: idx, reversed }
      }
    }
  }

  if (slotCache.size > 64) slotCache.clear()
  slotCache.set(slot, best)
  return best
}

/**
 * True 3D spherical dot-matrix ripple pulse projected onto the curved Earth surface.
 * Automatically foreshortens near the limb and disappears once rotated onto the far side.
 */
function drawTouchdownRipple(
  ctx: CanvasRenderingContext2D,
  coord: Point,
  rippleElapsed: number,
  sphere: GeoProjection,
  center: Point,
) {
  if (rippleElapsed < 0 || rippleElapsed > rippleDuration) return

  const vis = frontVisibility(coord, center, 0)
  if (vis <= 0.01) return

  const projected = sphere(coord)
  if (!projected) return
  const [lx, ly] = projected
  if (lx < -24 || lx > 504 || ly < -12 || ly > 182) return

  const p = clamp(rippleElapsed / rippleDuration)
  ctx.save()

  // 1. Soft radial core beacon at exact landing airport
  const coreAlpha = ease(rippleElapsed / 0.14) * (1 - easeOut((p - 0.15) / 0.85)) * vis
  if (coreAlpha > 0.01) {
    const glow = ctx.createRadialGradient(lx, ly, 0, lx, ly, 12)
    glow.addColorStop(0, `rgba(225,248,255,${(0.95 * coreAlpha).toFixed(3)})`)
    glow.addColorStop(0.45, `rgba(110,200,255,${(0.42 * coreAlpha).toFixed(3)})`)
    glow.addColorStop(1, 'rgba(70,165,255,0)')
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(lx, ly, 12, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = `rgba(245,252,255,${coreAlpha.toFixed(3)})`
    ctx.beginPath()
    ctx.arc(lx, ly, 1.85, 0, Math.PI * 2)
    ctx.fill()
  }

  // 2. Two staggered 3D geodesic dot-matrix rings wrapping around the curved globe surface
  const rings = [
    { delay: 0, dur: 1.25, maxAng: 0.068, dots: 14, dotR: 1.25 },
    { delay: 0.28, dur: 1.32, maxAng: 0.098, dots: 18, dotR: 1.05 },
  ]
  for (const ring of rings) {
    const rp = (rippleElapsed - ring.delay) / ring.dur
    if (rp <= 0 || rp >= 1) continue
    const eased = easeOut(rp)
    const ang = 0.008 + eased * ring.maxAng
    const baseAlpha = Math.sin(Math.min(1, rp * 4) * (Math.PI / 2)) * (1 - eased) * 0.92 * vis
    if (baseAlpha <= 0.01) continue

    ctx.strokeStyle = `rgba(155,220,255,${(baseAlpha * 0.24).toFixed(3)})`
    ctx.lineWidth = 0.7
    ctx.beginPath()
    let drawing = false
    const segs = 36
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2
      const ptCoord = sphericalOffset(coord, ang, a)
      if (geoDistance(center, ptCoord) >= Math.PI / 2) {
        drawing = false
        continue
      }
      const sp = sphere(ptCoord)
      if (!sp) {
        drawing = false
        continue
      }
      if (!drawing) {
        ctx.moveTo(sp[0], sp[1])
        drawing = true
      } else {
        ctx.lineTo(sp[0], sp[1])
      }
    }
    ctx.stroke()

    const spin = eased * 0.32
    const maxDot = ring.dotR * (1 - eased * 0.35)
    for (let k = 0; k < ring.dots; k++) {
      const a = (k / ring.dots) * Math.PI * 2 + spin
      const ptCoord = sphericalOffset(coord, ang, a)
      const ptVis = frontVisibility(ptCoord, center, 0)
      if (ptVis <= 0.02) continue
      const sp = sphere(ptCoord)
      if (!sp || sp[1] > 176 || sp[1] < -4) continue
      const depth = Math.max(0.25, Math.cos(geoDistance(center, ptCoord)))
      const rDot = maxDot * (0.65 + 0.35 * Math.sqrt(depth))
      ctx.fillStyle = `rgba(205,238,255,${(baseAlpha * ptVis).toFixed(3)})`
      ctx.beginPath()
      ctx.arc(sp[0], sp[1], rDot, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  ctx.restore()
}

function drawPass(
  ctx: CanvasRenderingContext2D,
  slot: number,
  time: number,
  sphere: GeoProjection,
  center: Point,
) {
  const { routeIndex, reversed } = routeForSlot(slot)
  const pass = ROUTES[routeIndex]
  const interp = interpolators[routeIndex]
  if (time <= 0 || time >= pass.duration + rippleDuration) return

  const coordAt = (u: number): Point => interp(reversed ? 1 - u : u)
  const sample = (v: number): { pos: Point; vis: number } | null => {
    const u = v * 0.52 + ease(v) * 0.48
    const coord = coordAt(u)
    const lift = (pass.altitude * Math.sin(Math.PI * u)) / radius
    const vis = frontVisibility(coord, center, lift)
    if (vis <= 0) return null
    const projected = sphere(coord)
    if (!projected) return null
    const [x, y] = projected
    return { pos: [x + (x - cx) * lift, y + (y - cy) * lift], vis }
  }

  // Synchronized jet + trail lifecycle: trail always fades out together with the jet (never lingers if jet vanishes over limb)
  if (time < pass.duration + landingFade) {
    const t = clamp(time / pass.duration)
    const head = sample(t)
    const endFade = 1 - ease((time - pass.duration + 0.12) / (landingFade + 0.12))
    const headAlpha = head ? endFade * head.vis : 0

    if (head && headAlpha > 0.01) {
      const from = Math.max(0, time - trailDuration) / pass.duration
      const steps = 42
      const visiblePts: Point[] = []
      for (let i = 0; i <= steps; i++) {
        const s = sample(from + ((t - from) * i) / steps)
        if (s) visiblePts.push(s.pos)
      }

      const trailAlpha = ease(time / 0.8) * headAlpha
      if (visiblePts.length >= 2 && trailAlpha > 0.01) {
        const [tx, ty] = visiblePts[0]
        const [ex, ey] = visiblePts[visiblePts.length - 1]
        ctx.save()
        const trail = ctx.createLinearGradient(tx, ty, ex, ey)
        trail.addColorStop(0, 'rgba(101,179,255,0)')
        trail.addColorStop(0.45, 'rgba(105,193,255,.48)')
        trail.addColorStop(1, 'rgba(215,247,255,.97)')
        ctx.globalAlpha = trailAlpha
        ctx.beginPath()
        ctx.moveTo(tx, ty)
        for (let i = 1; i < visiblePts.length; i++) {
          ctx.lineTo(visiblePts[i][0], visiblePts[i][1])
        }
        ctx.lineCap = 'round'
        ctx.lineWidth = 1.65 * pass.size
        ctx.strokeStyle = trail
        ctx.stroke()
        ctx.restore()
      }

      const airborne = Math.sin(Math.PI * t)
      const jetAlpha = ease(time / 0.46) * headAlpha
      if (jetAlpha > 0.01) {
        const a = sample(clamp(t - 0.004)) ?? head
        const b = sample(clamp(t + 0.004)) ?? head
        const [x, y] = head.pos
        const size = pass.size * (0.54 + 0.46 * Math.sqrt(airborne))
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(Math.atan2(b.pos[1] - a.pos[1], b.pos[0] - a.pos[0]))
        ctx.scale(size, size)
        ctx.globalAlpha = jetAlpha
        const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, 23)
        halo.addColorStop(0, 'rgba(141,226,255,.9)')
        halo.addColorStop(0.43, 'rgba(70,169,255,.37)')
        halo.addColorStop(1, 'rgba(50,135,255,0)')
        ctx.fillStyle = halo
        ctx.fillRect(-23, -23, 46, 46)
        ctx.fillStyle = '#f5fbff'
        jet ??= new Path2D(jetOutline)
        ctx.fill(jet)
        ctx.restore()
      }
    }
  }

  // Trigger 3D spherical dot-matrix touchdown ripple as the jet kisses the destination airport
  const rippleElapsed = time - (pass.duration - 0.18)
  if (rippleElapsed >= 0) {
    drawTouchdownRipple(ctx, reversed ? pass.from : pass.to, rippleElapsed, sphere, center)
  }
}

export function drawTraffic(ctx: CanvasRenderingContext2D, seconds: number, sphere: GeoProjection) {
  const center = globeCenter(sphere)
  const clock = seconds + 3
  const current = Math.floor(clock / interval)
  for (let i = current - 2; i <= current; i++) {
    drawPass(ctx, i, clock - i * interval, sphere, center)
  }
}
