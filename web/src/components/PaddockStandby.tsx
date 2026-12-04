'use client'

import Localized, { useLocale, useTranslator } from '@/components/Localized'
import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import {
  DEFAULT_IDLE_MS,
  STANDBY_OPEN_EVENT,
  STANDBY_SCENES,
  formatStandbyElapsed,
  isEditingFocused,
  isMediaCurrentlyPlaying,
  nextStandbyScene,
  pickRandomStandbyScene,
  shouldAutoStandby,
  type StandbyFlightSummary,
  type StandbyNoteSummary,
  type StandbyScene,
} from '@/lib/standby'
import { startStandbyField, type StandbyFieldController } from '@/lib/standby-field'

export interface PaddockStandbyProps {
  latestFlight?: StandbyFlightSummary
  latestNote?: StandbyNoteSummary
  initialTrackLabel?: string
  previewMode?: boolean
  initialOpenScene?: StandbyScene | 'random'
}

interface ClockReadout {
  localTime: string
  localDate: string
  utcTime: string
}

function readClock(locale: string): ClockReadout {
  const now = new Date()
  const localTime = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now)
  const localDate = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    weekday: 'short',
  }).format(now)
  const utcTime = now.toISOString().slice(11, 19)
  return { localTime, localDate, utcTime }
}

export default function PaddockStandby({
  latestFlight,
  latestNote,
  initialTrackLabel = 'TRACK CLEAR',
  previewMode = false,
  initialOpenScene,
}: PaddockStandbyProps) {
  const t = useTranslator()
  const locale = useLocale()
  const pathname = usePathname() || '/'

  const [open, setOpen] = useState(previewMode)
  const [ready, setReady] = useState(false)
  const [intro, setIntro] = useState(false)
  const [closing, setClosing] = useState(false)
  const [fading, setFading] = useState(false)
  const [scene, setScene] = useState<StandbyScene>('in-pit')
  const [replayNonce, setReplayNonce] = useState(0)
  const [trackLabel, setTrackLabel] = useState(initialTrackLabel)
  const [clock, setClock] = useState<ClockReadout>({
    localTime: '--:--:--',
    localDate: '----',
    utcTime: '--:--:--',
  })
  const [elapsed, setElapsed] = useState(0)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const splashRef = useRef<HTMLParagraphElement>(null)
  const bugRef = useRef<HTMLSpanElement>(null)
  const fieldRef = useRef<StandbyFieldController | null>(null)
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const exitTimersRef = useRef<ReturnType<typeof setTimeout>[]>([])
  const lastActivityRef = useRef(0)
  const openedAtRef = useRef(0)
  const openRef = useRef(open)
  const closingRef = useRef(closing)
  const pathRef = useRef(pathname)
  const pointerOriginRef = useRef<{ x: number; y: number } | null>(null)
  const didInitRef = useRef(false)

  openRef.current = open
  closingRef.current = closing
  pathRef.current = pathname

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current)
      idleTimerRef.current = null
    }
  }, [])

  const clearExitTimers = useCallback(() => {
    exitTimersRef.current.forEach(clearTimeout)
    exitTimersRef.current = []
  }, [])

  const openStandby = useCallback(
    (requestedScene?: StandbyScene) => {
      clearExitTimers()
      setClosing(false)
      setFading(false)
      setReady(false)
      setElapsed(0)
      openedAtRef.current = performance.now()
      pointerOriginRef.current = null
      setScene(requestedScene ?? pickRandomStandbyScene())
      setOpen(true)
    },
    [clearExitTimers],
  )

  const scheduleIdle = useCallback(() => {
    if (previewMode || openRef.current) return
    clearIdleTimer()
    idleTimerRef.current = setTimeout(() => {
      const allowed = shouldAutoStandby({
        pathname: pathRef.current,
        hidden: document.hidden,
        hasOpenDialog: !!document.querySelector('dialog[open]'),
        isEditing: isEditingFocused(),
        arrivalPlaying: document.documentElement.dataset.merakArrival === 'playing',
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        mediaPlaying: isMediaCurrentlyPlaying(),
      })
      if (allowed) {
        openStandby()
      } else {
        scheduleIdle()
      }
    }, DEFAULT_IDLE_MS)
  }, [clearIdleTimer, openStandby, previewMode])

  const runExit = useCallback(
    (onDone: () => void) => {
      if (!openRef.current || closingRef.current) return
      clearExitTimers()
      setIntro(false)
      setClosing(true)
      fieldRef.current?.exit()
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
      if (reduce) {
        setFading(true)
        exitTimersRef.current.push(setTimeout(onDone, 120))
        return
      }
      exitTimersRef.current.push(
        setTimeout(() => setFading(true), 580),
        setTimeout(onDone, 920),
      )
    },
    [clearExitTimers],
  )

  const wake = useCallback(() => {
    if (previewMode) return
    runExit(() => {
      setOpen(false)
      setClosing(false)
      setFading(false)
      setReady(false)
      scheduleIdle()
    })
  }, [previewMode, runExit, scheduleIdle])

  const testExitInPreview = useCallback(() => {
    if (!previewMode || closingRef.current) return
    runExit(() => {
      exitTimersRef.current.push(
        setTimeout(() => {
          setClosing(false)
          setFading(false)
          setReady(false)
          setReplayNonce((n) => n + 1)
        }, 320),
      )
    })
  }, [previewMode, runExit])

  // Sync live track label from RaceControl
  useEffect(() => {
    const syncTrack = () => {
      const label = document.documentElement.dataset.trackLabel
      if (label) setTrackLabel(label)
    }
    syncTrack()
    window.addEventListener('merak-track-status', syncTrack)
    return () => window.removeEventListener('merak-track-status', syncTrack)
  }, [])

  // Prewarm the tiny MERAK subset font during idle time after initial page load
  useEffect(() => {
    if (previewMode || !document.fonts?.load) return
    let idleId: number | undefined
    const warmup = () => {
      void document.fonts.load('900 26px "Archivo MERAK"', 'MERAK').catch(() => {})
    }
    const timer = setTimeout(() => {
      if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(warmup, { timeout: 3000 })
      } else {
        warmup()
      }
    }, 4000)
    return () => {
      clearTimeout(timer)
      if (idleId !== undefined && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId)
      }
    }
  }, [previewMode])

  // Listen for manual open event from TowerControl (⌘K)
  useEffect(() => {
    if (previewMode) return
    const onManualOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ scene?: StandbyScene } | undefined>).detail
      clearIdleTimer()
      openStandby(detail?.scene)
    }
    window.addEventListener(STANDBY_OPEN_EVENT, onManualOpen)
    return () => window.removeEventListener(STANDBY_OPEN_EVENT, onManualOpen)
  }, [clearIdleTimer, openStandby, previewMode])

  useEffect(() => {
    if (didInitRef.current) return
    didInitRef.current = true
    if (initialOpenScene && !previewMode) {
      clearIdleTimer()
      openStandby(initialOpenScene === 'random' ? undefined : initialOpenScene)
    }
  }, [clearIdleTimer, initialOpenScene, openStandby, previewMode])

  // Site-wide idle activity tracking
  useEffect(() => {
    if (previewMode) return
    if (open) {
      clearIdleTimer()
      return
    }
    scheduleIdle()
    const onActivity = () => {
      const now = performance.now()
      if (now - lastActivityRef.current < 1000) return
      lastActivityRef.current = now
      scheduleIdle()
    }
    const events: (keyof WindowEventMap)[] = [
      'pointerdown',
      'pointermove',
      'keydown',
      'wheel',
      'touchstart',
      'scroll',
    ]
    events.forEach((name) => window.addEventListener(name, onActivity, { passive: true }))
    document.addEventListener('visibilitychange', onActivity)
    return () => {
      clearIdleTimer()
      events.forEach((name) => window.removeEventListener(name, onActivity))
      document.removeEventListener('visibilitychange', onActivity)
    }
  }, [open, pathname, previewMode, clearIdleTimer, scheduleIdle])

  // Close immediately if the route changes while open
  const previousPathRef = useRef(pathname)
  useEffect(() => {
    if (previousPathRef.current !== pathname) {
      previousPathRef.current = pathname
      if (!previewMode && openRef.current) {
        clearExitTimers()
        setOpen(false)
        setClosing(false)
        setFading(false)
        setReady(false)
      }
    }
  }, [pathname, previewMode, clearExitTimers])

  // WebGL halftone field + recovery-style Archivo MERAK splash fly-to-corner + HUD reveal
  useEffect(() => {
    if (!open) return
    const canvas = canvasRef.current
    if (!canvas) return

    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    const controller = startStandbyField(canvas, scene, { reduce })
    fieldRef.current = controller

    if (reduce) {
      setIntro(false)
      setReady(true)
      return () => {
        controller.stop()
        if (fieldRef.current === controller) fieldRef.current = null
      }
    }

    setReady(false)
    setIntro(true)

    let done = false
    let frame = 0
    const animations: Animation[] = []
    const readyDelay = scene === 'in-pit' ? 1650 : 1350
    const readyTimer = setTimeout(() => {
      if (!done) setReady(true)
    }, readyDelay)
    const releaseTimer = setTimeout(() => {
      if (!done) setIntro(false)
    }, 2800)

    const begin = () => {
      if (done) return
      frame = requestAnimationFrame(() => {
        if (done) return
        const splash = splashRef.current
        const target = bugRef.current
        if (!splash || !target) {
          setIntro(false)
          return
        }

        const from = splash.getBoundingClientRect()
        const to = target.getBoundingClientRect()
        if (!from.width || !to.width) {
          setIntro(false)
          return
        }

        const dx = to.left + to.width / 2 - (from.left + from.width / 2)
        const dy = to.top + to.height / 2 - (from.top + from.height / 2)
        const end = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(${to.width / from.width})`

        const appear = splash.animate([{ opacity: 0 }, { opacity: 1 }], {
          delay: 380,
          duration: 250,
          fill: 'forwards',
        })
        const move = splash.animate(
          [{ transform: 'translate(-50%, -50%)' }, { transform: end }],
          {
            delay: 1250,
            duration: 1000,
            easing: 'cubic-bezier(.7,0,.15,1)',
            fill: 'forwards',
          },
        )
        animations.push(appear, move)
        move.onfinish = () => {
          if (done) return
          setIntro(false)
          const handoff = splash.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 80,
            fill: 'forwards',
          })
          animations.push(handoff)
        }
      })
    }

    const fontTimer = setTimeout(begin, 350)
    if (document.fonts?.load) {
      document.fonts
        .load('900 26px "Archivo MERAK"', 'MERAK')
        .then(() => {
          clearTimeout(fontTimer)
          if (!frame) begin()
        })
        .catch(() => {})
    } else {
      clearTimeout(fontTimer)
      begin()
    }

    return () => {
      done = true
      clearTimeout(readyTimer)
      clearTimeout(releaseTimer)
      clearTimeout(fontTimer)
      cancelAnimationFrame(frame)
      animations.forEach((a) => a.cancel())
      controller.stop()
      if (fieldRef.current === controller) fieldRef.current = null
    }
  }, [open, scene, replayNonce])

  // Live clock and standby duration counter
  useEffect(() => {
    if (!open) return
    const startedAt = Date.now()
    const update = () => {
      setClock(readClock(locale))
      setElapsed(Math.floor((Date.now() - startedAt) / 1000))
    }
    update()
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [open, locale])

  // Wake listeners while open (disabled in previewMode so user can inspect freely)
  useEffect(() => {
    if (!open || previewMode) return

    const armed = () => performance.now() - openedAtRef.current > 450
    const isControlTarget = (target: EventTarget | null) =>
      target instanceof Element && !!target.closest('[data-standby-control]')

    const onKeyDown = (event: KeyboardEvent) => {
      if (!armed()) return
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        setScene((current) => nextStandbyScene(current))
        return
      }
      if (isControlTarget(event.target) && (event.key === 'Enter' || event.key === ' ')) {
        return
      }
      event.preventDefault()
      wake()
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!armed() || isControlTarget(event.target)) return
      wake()
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!armed()) {
        pointerOriginRef.current = { x: event.clientX, y: event.clientY }
        return
      }
      if (!pointerOriginRef.current) {
        pointerOriginRef.current = { x: event.clientX, y: event.clientY }
        return
      }
      const dx = event.clientX - pointerOriginRef.current.x
      const dy = event.clientY - pointerOriginRef.current.y
      if (dx * dx + dy * dy > 14 * 14) {
        wake()
      }
    }

    const onWheel = () => {
      if (armed()) wake()
    }

    const onTouchStart = (event: TouchEvent) => {
      if (!armed() || isControlTarget(event.target)) return
      wake()
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('wheel', onWheel, { passive: true })
    window.addEventListener('touchstart', onTouchStart, { passive: true })

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('touchstart', onTouchStart)
    }
  }, [open, previewMode, wake])

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      clearIdleTimer()
      clearExitTimers()
    }
  }, [clearIdleTimer, clearExitTimers])

  if (!open) return null

  const sceneTitle = scene === 'in-pit' ? 'IN PIT · STANDBY' : 'BLUE FLAG · STANDBY'
  const sceneLead = t(scene === 'in-pit' ? 'standby.inPitLead' : 'standby.blueFlagLead')
  const radioText = latestNote?.text?.trim()
  const radioDate = latestNote?.date
    ? latestNote.date.slice(0, 10).replaceAll('-', '.')
    : undefined

  return (
    <Localized>
      <>
        {previewMode && (
          <div
            className="standby-preview-dock"
            data-standby-control="true"
            role="region"
            aria-label={t('standby.previewTitle')}
          >
            <div className="standby-preview-group" role="group" aria-label={t('standby.switchScene')}>
              {STANDBY_SCENES.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={scene === item}
                  onClick={() => setScene(item)}
                >
                  {item === 'in-pit' ? 'IN PIT' : 'BLUE FLAG'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                clearExitTimers()
                setClosing(false)
                setFading(false)
                setReplayNonce((n) => n + 1)
              }}
            >
              {t('standby.replayIntro')}
            </button>
            <button type="button" onClick={testExitInPreview}>
              {t('standby.testExit')}
            </button>
            <a href="/">{t('standby.backToSite')}</a>
          </div>
        )}

        <div
          className={
            'paddock-standby' +
            (ready ? ' is-ready' : '') +
            (closing ? ' is-closing' : '') +
            (fading ? ' is-fading' : '') +
            (previewMode ? ' is-preview' : '')
          }
          data-scene={scene}
          data-intro={intro ? 'true' : undefined}
          role="dialog"
          aria-modal="true"
          aria-label={sceneTitle}
        >
          <p ref={splashRef} className="standby-splash" aria-hidden="true">
            <span className="standby-mark">MERAK</span>
          </p>

          <div className="standby-backdrop" aria-hidden="true">
            <canvas ref={canvasRef} className="standby-canvas" />
          </div>
          <div className="standby-scrim" aria-hidden="true" />

          <header className="standby-top">
            <span className="standby-track-pill standby-rise">
              <i aria-hidden="true" />
              {trackLabel}
            </span>
            <span ref={bugRef} className="standby-bug" aria-hidden="true">
              <span className="standby-mark">MERAK</span>
            </span>
          </header>

          <section className="standby-hero" aria-label={sceneTitle}>
            <p className="standby-headline standby-rise" style={{ ['--d' as string]: 40 }}>
              {sceneTitle}
            </p>

            <div className="standby-clock-wrap">
              <div className="standby-stripes" aria-hidden="true">
                <i />
                <i />
              </div>
              <p
                className="standby-clock standby-rise"
                style={{ ['--d' as string]: 90 }}
                aria-live="off"
              >
                {clock.localTime}
              </p>
            </div>

            <p className="standby-lead standby-rise" style={{ ['--d' as string]: 120 }}>
              {sceneLead}
            </p>

            <div className="standby-clock-meta standby-rise" style={{ ['--d' as string]: 160 }}>
              <span>{clock.localDate}</span>
              <span>
                {t('standby.utcTime')} {clock.utcTime}
              </span>
              <span>{formatStandbyElapsed(elapsed)}</span>
            </div>

            {(latestFlight || radioText) && (
              <ul className="standby-timing standby-rise" style={{ ['--d' as string]: 210 }}>
                {latestFlight && (
                  <li>
                    <span>{t('standby.latestFlight')}</span>
                    <strong>
                      {latestFlight.from} → {latestFlight.to}
                    </strong>
                    <small>
                      {[latestFlight.number, latestFlight.date].filter(Boolean).join(' · ')}
                    </small>
                  </li>
                )}
                {radioText && (
                  <li>
                    <span>{t('standby.latestRadio')}</span>
                    <strong data-i18n="off">“{radioText}”</strong>
                    {radioDate && <small>{radioDate}</small>}
                  </li>
                )}
              </ul>
            )}
          </section>

          <footer className="standby-foot standby-rise" style={{ ['--d' as string]: 240 }}>
            <div
              className="standby-scene-switch"
              data-standby-control="true"
              role="group"
              aria-label={t('standby.switchScene')}
            >
              {STANDBY_SCENES.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={scene === item}
                  onClick={() => setScene(item)}
                >
                  {item === 'in-pit' ? 'IN PIT' : 'BLUE FLAG'}
                </button>
              ))}
            </div>

            {!previewMode && (
              <button
                type="button"
                className="standby-exit-btn"
                data-standby-control="true"
                onClick={wake}
              >
                {t('standby.exit')} <kbd>ESC</kbd>
              </button>
            )}
          </footer>
        </div>
      </>
    </Localized>
  )
}
