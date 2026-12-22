'use client'

import { useEffect, useRef, useState } from 'react'

const DIGITS_ONCE = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const
const DIGITS_TWICE = [...DIGITS_ONCE, ...DIGITS_ONCE] as const

export default function CountUp({
  value,
  prefix = '',
  suffix = '',
  duration,
  localeFormat = true,
}: {
  value: number | null
  prefix?: string
  suffix?: string
  duration?: number
  localeFormat?: boolean
}) {
  const ref = useRef<HTMLSpanElement | null>(null)
  const target = value !== null && Number.isFinite(value) ? Math.round(value) : null
  const [inView, setInView] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      setReducedMotion(true)
      setInView(true)
      return
    }

    const el = ref.current
    if (!el) return

    let rafId = 0
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          observer.disconnect()
          // Two rAFs ensure initial translateY(0) is painted before transitioning
          rafId = requestAnimationFrame(() => {
            rafId = requestAnimationFrame(() => {
              setInView(true)
            })
          })
        }
      },
      { threshold: 0.15 },
    )
    observer.observe(el)

    return () => {
      observer.disconnect()
      if (rafId) cancelAnimationFrame(rafId)
    }
  }, [target])

  if (target === null) {
    return (
      <span ref={ref} data-i18n="off">
        —
      </span>
    )
  }

  const formatted = localeFormat ? target.toLocaleString('en-US') : String(target)

  if (reducedMotion || target === 0) {
    return (
      <span ref={ref} data-i18n="off">
        {prefix}
        {formatted}
        {suffix}
      </span>
    )
  }

  const chars = Array.from(formatted)
  const digitCount = chars.filter(c => c >= '0' && c <= '9').length
  let digitIndex = 0
  const baseMs = duration ? Math.min(Math.max(duration * 0.45, 700), 1050) : 820

  return (
    <span ref={ref} className="odometer" aria-label={`${prefix}${formatted}${suffix}`} data-i18n="off">
      {prefix && <span className="odometer-static" aria-hidden="true">{prefix}</span>}
      {chars.map((char, idx) => {
        if (char < '0' || char > '9') {
          return (
            <span key={`sep-${idx}`} className="odometer-static" aria-hidden="true">
              {char}
            </span>
          )
        }
        const pos = digitIndex
        digitIndex += 1
        const digitVal = Number(char)
        // Leftmost digit settles first; each digit to the right spins a little longer and locks in one-by-one
        const useExtraLap = digitCount > 1 && pos > 0
        const reel = useExtraLap ? DIGITS_TWICE : DIGITS_ONCE
        const targetStep = useExtraLap ? 10 + digitVal : digitVal
        const stepDuration = Math.round(baseMs + pos * 240)
        const stepDelay = Math.round(pos * 90)

        return (
          <span key={`d-${idx}-${digitVal}`} className="odometer-digit" aria-hidden="true">
            <span
              className="odometer-reel"
              style={{
                transform: inView ? `translate3d(0, -${targetStep * 1.08}em, 0)` : 'translate3d(0, 0, 0)',
                transitionDuration: `${stepDuration}ms`,
                transitionDelay: `${stepDelay}ms`,
              }}
            >
              {reel.map((d, i) => (
                <span key={i} className="odometer-cell">
                  {d}
                </span>
              ))}
            </span>
          </span>
        )
      })}
      {suffix && <span className="odometer-static" aria-hidden="true">{suffix}</span>}
    </span>
  )
}
