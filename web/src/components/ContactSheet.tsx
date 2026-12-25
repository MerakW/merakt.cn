'use client'

import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type TouchEvent } from 'react'
import { useLocale, useTranslator } from '@/components/Localized'

export type Frame = {
  slug: string
  src: string
  thumbnail: string
  alt: string
  aspect: number
  date: string
  credit: ReactNode
  caption: string
  meta: Partial<Record<'camera' | 'lens' | 'filmStock' | 'focal' | 'aperture' | 'shutter' | 'iso', string>>
}

const two = (n: number) => String(n).padStart(2, '0')

function Iris({ aperture }: { aperture: string }) {
  const f = Number.parseFloat(aperture.replace(/^[^0-9]+/, ''))
  if (!(f > 0)) return null
  // The entrance pupil diameter scales with 1/N. The blades meet on tangents to its edge.
  const r = 30 * Math.min(1, 2.8 / f)
  const blade = (Math.acos(r / 36) * 180) / Math.PI
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className="print-iris">
      <circle cx="50" cy="50" r="49.3" fill="none" stroke="currentColor" strokeOpacity=".25" />
      {Array.from({ length: 60 }, (_, i) => (
        <path
          key={i}
          transform={'rotate(' + i * 6 + ' 50 50)'}
          d={i % 5 === 0 ? 'M50 3v6' : 'M50 3v2.5'}
          stroke={i === 0 ? 'var(--hot)' : 'currentColor'}
          strokeWidth={i === 0 ? 3 : 1.2}
          opacity={i % 5 === 0 ? 1 : 0.44}
        />
      ))}
      <circle cx="50" cy="50" r="36" fill="currentColor" fillOpacity=".17" stroke="currentColor" />
      <g className="print-blades" style={{ transform: 'rotate(' + blade + 'deg)' }}>
        {Array.from({ length: 8 }, (_, i) => (
          <g key={i} transform={'rotate(' + i * 45 + ' 50 50)'}>
            <path
              className="print-seam"
              d="M50 14v36"
              stroke="currentColor"
              strokeWidth="1.1"
              style={{
                transform: 'rotate(' + (90 - blade) + 'deg) scaleY(' + Math.sqrt(1 - (r / 36) ** 2) + ')',
              }}
            />
          </g>
        ))}
      </g>
      <circle cx="50" cy="50" r={r} stroke="currentColor" strokeWidth="1.1" fill="var(--ground)" />
    </svg>
  )
}

export default function ContactSheet({
  frames,
  onDetails,
}: {
  frames: Frame[]
  onDetails: (slug: string, trigger: HTMLElement | null) => void
}) {
  const t = useTranslator()
  const stage = useRef<HTMLButtonElement>(null)
  const [index, setIndex] = useState(0)
  const viewer = useRef<HTMLDialogElement>(null)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const en = useLocale() === 'en'
  const frame = frames[index] || frames[0]
  const meta = frame.meta
  const values = [
    [en ? 'Focal' : '焦距', meta.focal],
    [en ? 'Aperture' : '光圈', meta.aperture],
    [en ? 'Shutter' : '快门', meta.shutter],
    ['ISO', meta.iso],
  ].filter(([, val]) => val)
  function step(direction: number) {
    setIndex((i) => (i + direction + frames.length) % frames.length)
  }
  function start(e: TouchEvent) {
    const touch = e.touches[0]
    swipe.current = e.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null
  }
  function end(e: TouchEvent) {
    if (!swipe.current) return
    const dx = e.changedTouches[0].clientX - swipe.current.x
    const dy = e.changedTouches[0].clientY - swipe.current.y
    swipe.current = null
    if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 1.3) step(dx < 0 ? 1 : -1)
    else if (dy > 65 && Math.abs(dx) < dy * 0.6) viewer.current?.close()
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        !viewer.current?.open &&
        (!stage.current ||
          stage.current.getBoundingClientRect().bottom <= 0 ||
          document.querySelector('dialog[open]'))
      )
        return
      if (
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.defaultPrevented ||
        (e.target as Element)?.closest?.(
          '.site-nav, .ff-index, .ff-end, select, input, textarea, [role=dialog]',
        )
      )
        return
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        setIndex((i) => (i + (e.key === 'ArrowRight' ? 1 : -1) + frames.length) % frames.length)
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [frames.length])
  const nav = (dir: number) => (
    <button
      type="button"
      className="print-step"
      aria-label={dir === 1 ? (en ? 'Next' : '下一张') : en ? 'Previous' : '上一张'}
      onClick={() => step(dir)}
    >
      <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        aria-hidden="true"
      >
        <path d={dir === 1 ? 'M3 12H21M14 5L21 12L14 19' : 'M21 12H3M10 5L3 12L10 19'} />
      </svg>
    </button>
  )
  return (
    <section id="ff-top" className="print-room" aria-label={t('gallery.reelLabel')}>
      <div className="print-layout" data-wide={frame.aspect > 1} data-exif={!!Object.keys(meta).length}>
        <header className="print-mast">
          <div className="print-edition">
            <i aria-hidden="true" />
            MERAK &nbsp;/&nbsp; PHOTO LOG
          </div>
          <h1>
            FURSUIT <span>FRIDAY</span>
          </h1>
          <div className="print-count">
            <span>
              <b>{two(index + 1)}</b> / {two(frames.length)}
            </span>
            <a href="#ff-index">
              {t('gallery.browseAll')} <span aria-hidden="true">↓</span>
            </a>
          </div>
        </header>
        <div className="print-copy" aria-live="polite">
          {frames.map((item, i) => (
            <div className="print-caption" key={item.slug} inert={index !== i}>
              <time dateTime={item.date}>{item.date.replaceAll('-', '.')}</time>
              {item.caption && <h2>{item.caption}</h2>}
              {item.credit}
            </div>
          ))}
        </div>
        <div
          className="print-stage"
          onTouchStart={start}
          onTouchEnd={end}
          onTouchCancel={() => {
            swipe.current = null
          }}
        >
          <button
            type="button"
            className="print-photo"
            ref={stage}
            style={{ '--ratio': frame.aspect } as CSSProperties}
            onClick={() => viewer.current?.showModal()}
            aria-label={en ? 'View full photo' : '查看大图'}
          >
            <span className="print-window">
              {frames.map((item, i) => (
                <img
                  key={item.slug}
                  src={item.src}
                  alt={item.alt || item.caption}
                  aria-hidden={index !== i}
                  data-wide={item.aspect > 1}
                  style={{ '--ratio': item.aspect } as CSSProperties}
                  fetchPriority={index === i ? 'high' : 'auto'}
                />
              ))}
            </span>
            <i />
            <i />
            <i />
            <i />
          </button>
        </div>
        {Object.keys(meta).length > 0 && (
          <section className="print-exif" aria-label={en ? 'Exposure' : '拍摄参数'}>
            {meta.aperture && <Iris aperture={meta.aperture} />}
            <div className="print-kit" key={[meta.camera, meta.lens, meta.filmStock].join('/')}>
              {meta.camera && <strong>{meta.camera}</strong>}
              {meta.lens && <span>{meta.lens}</span>}
              {meta.filmStock && <span>{meta.filmStock}</span>}
            </div>
            {values.length > 0 && (
              <dl>
                {values.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd key={value}>{value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        )}
        <div className="print-strip" role="group" aria-label={en ? 'Choose a frame' : '选择照片'}>
          {nav(-1)}
          <div
            className="print-thumbs"
            style={{ '--selected': index, '--count': frames.length } as CSSProperties}
          >
            {frames.map((item, i) => (
              <button
                key={item.slug}
                type="button"
                aria-pressed={index === i}
                aria-label={item.date + ' ' + item.caption}
                onClick={() => setIndex(i)}
              >
                <img src={item.thumbnail} alt="" />
              </button>
            ))}
          </div>
          {nav(1)}
        </div>
      </div>
      <dialog
        ref={viewer}
        className="print-viewer"
        aria-label={en ? 'Photo viewer' : '照片浏览'}
        onTouchStart={start}
        onTouchEnd={end}
        onTouchCancel={() => {
          swipe.current = null
        }}
      >
        <button type="button" aria-label={en ? 'Close' : '关闭'} onClick={() => viewer.current?.close()}>
          {frames.map((item, i) => (
            <img key={item.slug} src={item.src} alt={item.alt || item.caption} aria-hidden={index !== i} />
          ))}
          <span aria-hidden="true">×</span>
        </button>
        {nav(-1)}
        {nav(1)}
        <button
          type="button"
          className="print-details"
          onClick={() => {
            viewer.current?.close()
            onDetails(frame.slug, stage.current)
          }}
        >
          {en ? 'View post' : '查看本期'} ↗
        </button>
      </dialog>
    </section>
  )
}
