'use client'

import Localized from '@/components/Localized'
import { useEffect, useRef, useState } from 'react'

interface CelestialProgressBarsProps {
  earthPct: number
  moonPct: number
  earthText: string
  moonText: string
  earthMiniLandPath: string
}

export default function CelestialProgressBars({
  earthPct,
  moonPct,
  earthText,
  moonText,
  earthMiniLandPath,
}: CelestialProgressBarsProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(e => e.isIntersecting)) {
          // Wait one frame so initial scaleX(0.1) paints before transitioning to full width
          requestAnimationFrame(() => {
            requestAnimationFrame(() => setVisible(true))
          })
          observer.disconnect()
        }
      },
      { threshold: 0.2 },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <Localized>
      <div ref={rootRef} className="bento-celestial-bars" data-ready={visible ? 'true' : 'false'}>
      <div className="bento-celestial-bar">
        <span
          className="bento-celestial-fill"
          style={{ width: `${earthPct.toFixed(1)}%` }}
          aria-hidden="true"
        />
        <span className="bento-celestial-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <defs>
              <clipPath id="bento-mini-earth-clip">
                <circle cx="12" cy="12" r="10.4" />
              </clipPath>
              <radialGradient id="bento-mini-ocean" cx="34%" cy="28%" r="74%">
                <stop offset="0%" stopColor="#67d1ff" />
                <stop offset="52%" stopColor="#2563eb" />
                <stop offset="100%" stopColor="#0b1f5c" />
              </radialGradient>
              <linearGradient id="bento-mini-land" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#86efac" />
                <stop offset="100%" stopColor="#16a34a" />
              </linearGradient>
              <radialGradient id="bento-mini-shade" cx="30%" cy="26%" r="72%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.24" />
                <stop offset="55%" stopColor="#ffffff" stopOpacity="0" />
                <stop offset="88%" stopColor="#020617" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#7dd3fc" stopOpacity="0.25" />
              </radialGradient>
            </defs>
            <circle cx="12" cy="12" r="10.4" fill="url(#bento-mini-ocean)" />
            <g clipPath="url(#bento-mini-earth-clip)">
              <path d={earthMiniLandPath} fill="url(#bento-mini-land)" opacity="0.95" />
            </g>
            <circle cx="12" cy="12" r="10.4" fill="url(#bento-mini-shade)" />
          </svg>
        </span>
        <span className="bento-celestial-text">
          <b data-i18n="off">{earthText}x</b> {'@i18n:profile.flights.aroundWorld@'}
        </span>
      </div>

      <div className="bento-celestial-bar">
        <span
          className="bento-celestial-fill bento-celestial-fill-2"
          style={{ width: `${moonPct.toFixed(1)}%` }}
          aria-hidden="true"
        />
        <span className="bento-celestial-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <defs>
              <radialGradient id="bento-mini-moon" cx="32%" cy="28%" r="74%">
                <stop offset="0%" stopColor="#f8fafc" />
                <stop offset="55%" stopColor="#cbd5e1" />
                <stop offset="100%" stopColor="#64748b" />
              </radialGradient>
            </defs>
            <circle cx="12" cy="12" r="10.4" fill="url(#bento-mini-moon)" />
            <circle cx="8.4" cy="9.2" r="2.2" fill="#64748b" opacity="0.45" />
            <circle cx="15.2" cy="8.4" r="1.4" fill="#64748b" opacity="0.38" />
            <circle cx="13.8" cy="15.2" r="2.5" fill="#475569" opacity="0.42" />
            <circle cx="7.8" cy="15.4" r="1.1" fill="#475569" opacity="0.35" />
          </svg>
        </span>
        <span className="bento-celestial-text">
          <b data-i18n="off">{moonText}x</b> {'@i18n:profile.flights.toMoon@'}
        </span>
      </div>
    </div>
    </Localized>
  )
}
