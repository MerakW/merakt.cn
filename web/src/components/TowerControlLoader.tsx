'use client'

import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'
import { setTelemetry } from '@/lib/cockpit'
import type { TowerControlProps } from './TowerControl'

const LazyTowerControl = dynamic(() => import('./TowerControl'), { ssr: false })

export default function TowerControlLoader(props: TowerControlProps) {
  const [state, setState] = useState<{
    mounted: boolean
    initialOpen: boolean
    initialToast?: string
  }>({ mounted: false, initialOpen: false })

  useEffect(() => {
    if (state.mounted) return
    if (document.documentElement.dataset.telemetry === 'true') {
      setState({ mounted: true, initialOpen: false })
      return
    }
    const open = () => setState(prev => ({ ...prev, mounted: true, initialOpen: true }))
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      const editing = Boolean(el?.closest('input,textarea,select,[contenteditable=true]'))
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        open()
      } else if (
        !editing &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 't' &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault()
        setTelemetry(document.documentElement.dataset.telemetry !== 'true')
        setState(prev => ({ ...prev, mounted: true, initialOpen: false }))
      }
    }
    const onTelemetry = () => {
      if (document.documentElement.dataset.telemetry === 'true') {
        setState(prev => ({ ...prev, mounted: true }))
      }
    }
    const onToast = (e: Event) => {
      const detail = String((e as CustomEvent).detail)
      setState(prev => ({ ...prev, mounted: true, initialToast: detail }))
    }

    window.addEventListener('merak-open-tower', open)
    window.addEventListener('keydown', onKey)
    window.addEventListener('merak-telemetry', onTelemetry)
    window.addEventListener('merak-toast', onToast)
    return () => {
      window.removeEventListener('merak-open-tower', open)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('merak-telemetry', onTelemetry)
      window.removeEventListener('merak-toast', onToast)
    }
  }, [state.mounted])

  if (!state.mounted) {
    return (
      <button
        className="tower-launch"
        onClick={() => setState({ mounted: true, initialOpen: true })}
      >
        <i className="tower-launch-dot" aria-hidden="true" />
        TOWER CONTROL <kbd>⌘ / Ctrl K</kbd>
      </button>
    )
  }

  return (
    <LazyTowerControl
      {...props}
      initialOpen={state.initialOpen}
      initialToast={state.initialToast}
    />
  )
}
