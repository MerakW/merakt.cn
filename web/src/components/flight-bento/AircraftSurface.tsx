'use client'

import { useEffect, useRef, type RefObject } from 'react'

// Average the silhouette independently of the paint. A tent kernel keeps the
// edge continuous on browsers that don't implement CanvasRenderingContext2D.filter.
function smoothOutline(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const frame = ctx.getImageData(0, 0, width, height)
  const pixels = frame.data
  const horizontal = new Uint8Array(width * height)
  const radius = 4
  const weight = (radius + 1) ** 2
  for (let p = radius; p < horizontal.length - radius; p++) {
    const i = p * 4 + 3
    if (!pixels[i] && !pixels[i - radius * 4] && !pixels[i + radius * 4]) continue
    let sum = 0
    for (let d = -radius; d <= radius; d++) sum += pixels[i + d * 4] * (radius + 1 - Math.abs(d))
    horizontal[p] = Math.round(sum / weight)
  }
  for (let p = radius * width; p < horizontal.length - radius * width; p++) {
    const i = p * 4 + 3
    if (!pixels[i] && !horizontal[p] && !horizontal[p - width] && !horizontal[p + width]) continue
    let sum = 0
    for (let d = -radius; d <= radius; d++) sum += horizontal[p + d * width] * (radius + 1 - Math.abs(d))
    const coverage = sum / (weight * 255)
    if (coverage === 0 || coverage === 1) continue
    const alpha = pixels[i]
    const smooth = 255 * coverage * coverage * (3 - 2 * coverage)
    if (smooth > alpha && alpha < 160) {
      // Newly covered pixels need the nearest solid colour, not transparent black.
      let source = i
      for (const j of [i - 4, i + 4, i - width * 4, i + width * 4]) if (pixels[j] > pixels[source]) source = j
      if (pixels[source] < 16) continue
      for (let c = 1; c <= 3; c++) pixels[i - c] = pixels[source - c]
    }
    pixels[i] = 0.1 * alpha + 0.9 * smooth
  }
  ctx.putImageData(frame, 0, 0)
}

function layer(width: number, height: number, read = false) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas.getContext('2d', { willReadFrequently: read })
}

function render(image: HTMLImageElement, target: HTMLCanvasElement, width: number) {
  const w = image.naturalWidth,
    h = image.naturalHeight
  if (!width || !w || !h) return
  const out = target.getContext('2d')
  if (!out) return
  const height = Math.round((width * h) / w)
  let source: HTMLImageElement | HTMLCanvasElement = image
  if (width * 2 >= w) {
    const full = layer(w, h, true)
    if (!full) return
    full.drawImage(image, 0, 0)
    smoothOutline(full, w, h)
    source = full.canvas
  } else {
    // Exact half steps preserve small features before the final fractional resize.
    let sw = w,
      sh = h
    while (sw > width * 4) {
      sw = Math.ceil(sw / 2)
      sh = Math.ceil(sh / 2)
      const half = layer(sw, sh)
      if (!half) return
      half.drawImage(source, 0, 0, half.canvas.width, half.canvas.height)
      source = half.canvas
    }
  }
  // Average four subpixel positions in premultiplied colour. Doing this on
  // the isolated plane keeps the nav lights out of the reconstruction filter.
  const samples = layer(width * 2, height * 2)
  if (!samples) return
  samples.imageSmoothingQuality = 'medium'
  samples.drawImage(source, 0, 0, width * 2, height * 2)
  target.width = width
  target.height = height
  out.globalCompositeOperation = 'lighter'
  out.globalAlpha = 0.25
  for (const x of [-0.17, 0.17])
    for (const y of [-0.17, 0.17]) {
      out.drawImage(samples.canvas, x, y, width, height)
    }
  target.hidden = false
  image.style.visibility = 'hidden'
}

export default function AircraftSurface({ image }: { image: RefObject<HTMLImageElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const target = canvas.current,
      element = image.current
    if (!element || !target) return
    let visible = false,
      frame = 0
    const draw = () => {
      const width = Math.round(parseFloat(getComputedStyle(element).width) * window.devicePixelRatio)
      if (!visible || (!target.hidden && target.width === width)) return
      render(element, target, width)
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      if (visible) frame = requestAnimationFrame(draw)
    }
    const view = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting
        schedule()
      },
      { rootMargin: '120px' },
    )
    const size = new ResizeObserver(schedule)
    view.observe(element)
    size.observe(element)
    window.addEventListener('resize', schedule)
    return () => {
      view.disconnect()
      size.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule)
      element.style.visibility = ''
    }
  }, [image])
  return <canvas ref={canvas} hidden aria-hidden="true" />
}
