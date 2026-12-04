'use client'

import dynamic from 'next/dynamic'
import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import {
  DEFAULT_IDLE_MS,
  STANDBY_OPEN_EVENT,
  isEditingFocused,
  isMediaCurrentlyPlaying,
  shouldAutoStandby,
  type StandbyScene,
} from '@/lib/standby'
import type { PaddockStandbyProps } from './PaddockStandby'

const LazyPaddockStandby = dynamic(() => import('./PaddockStandby'), { ssr: false })

export default function PaddockStandbyLoader(props: PaddockStandbyProps) {
  const pathname = usePathname() || '/'
  const [state, setState] = useState<{ mounted: boolean; scene?: StandbyScene | 'random' }>({
    mounted: false,
  })
  const pathRef = useRef(pathname)
  const lastActivityRef = useRef(0)
  pathRef.current = pathname

  useEffect(() => {
    if (state.mounted || !document.fonts?.load) return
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
  }, [state.mounted])

  useEffect(() => {
    if (state.mounted) return
    let idleTimer: ReturnType<typeof setTimeout> | null = null
    const clearIdle = () => {
      if (idleTimer) {
        clearTimeout(idleTimer)
        idleTimer = null
      }
    }
    const scheduleIdle = () => {
      clearIdle()
      idleTimer = setTimeout(() => {
        const allowed = shouldAutoStandby({
          pathname: pathRef.current,
          hidden: document.hidden,
          hasOpenDialog: Boolean(document.querySelector('dialog[open]')),
          isEditing: isEditingFocused(),
          arrivalPlaying: document.documentElement.dataset.merakArrival === 'playing',
          reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
          mediaPlaying: isMediaCurrentlyPlaying(),
        })
        if (allowed) {
          setState({ mounted: true, scene: 'random' })
        } else {
          scheduleIdle()
        }
      }, DEFAULT_IDLE_MS)
    }

    const onManualOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ scene?: StandbyScene } | undefined>).detail
      clearIdle()
      setState({ mounted: true, scene: detail?.scene ?? 'random' })
    }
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

    scheduleIdle()
    window.addEventListener(STANDBY_OPEN_EVENT, onManualOpen)
    events.forEach(name => window.addEventListener(name, onActivity, { passive: true }))
    document.addEventListener('visibilitychange', onActivity)

    return () => {
      clearIdle()
      window.removeEventListener(STANDBY_OPEN_EVENT, onManualOpen)
      events.forEach(name => window.removeEventListener(name, onActivity))
      document.removeEventListener('visibilitychange', onActivity)
    }
  }, [state.mounted, pathname])

  if (!state.mounted) return null
  return <LazyPaddockStandby {...props} initialOpenScene={state.scene} />
}
