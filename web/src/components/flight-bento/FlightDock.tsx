'use client'

import { useEffect, useState } from 'react'
import { useLocale } from '@/components/Localized'
import LiquidGlassDock from '@/components/LiquidGlassDock'
import { GlassButton } from '@/components/liquid-glass/glass-button'
import GlassMenu, { type GlassMenuProps } from './GlassMenu'
import FlightSymbol from './FlightSymbol'

export default function FlightDock({ onSearch, ...tabs }: GlassMenuProps & { onSearch: () => void }) {
  const [panel, setPanel] = useState<HTMLDivElement | null>(null)
  const [compact, setCompact] = useState(false)
  const en = useLocale() === 'en'

  useEffect(() => {
    if (!panel) return
    let lastY = window.scrollY
    let timer: number
    let pressed = false
    const busy = () => pressed || panel.dataset.more === 'true' || !!panel.querySelector(':focus-visible')
    function schedule() {
      clearTimeout(timer)
      if (!compact)
        timer = window.setTimeout(() => {
          if (!busy()) setCompact(true)
        }, 3200)
    }
    function scroll() {
      const y = Math.max(0, window.scrollY)
      if (Math.abs(y - lastY) < 14) return
      if (!busy() && !document.activeElement?.matches('.log-search input')) {
        setCompact(y > lastY)
        schedule()
      }
      lastY = y
    }
    const down = (event: PointerEvent) => {
      pressed = panel.contains(event.target as Node)
    }
    function up() {
      if (pressed) {
        pressed = false
        schedule()
      }
    }
    schedule()
    panel.addEventListener('focusout', schedule)
    window.addEventListener('scroll', scroll, { passive: true })
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointerup', up, true)
    document.addEventListener('pointercancel', up, true)
    return () => {
      clearTimeout(timer)
      panel.removeEventListener('focusout', schedule)
      window.removeEventListener('scroll', scroll)
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('pointercancel', up, true)
    }
  }, [panel, compact, tabs.value])

  function toggleNavigation(keyboard: boolean) {
    setCompact(!compact)
    if (keyboard)
      requestAnimationFrame(() => {
        const target = compact ? '[role="tab"][aria-selected="true"]' : '.dock-expand button'
        panel?.querySelector<HTMLElement>(target)?.focus({ preventScroll: true })
      })
  }

  return (
    <LiquidGlassDock active="/flights" ref={setPanel} compact={compact} onReselect={toggleNavigation}>
      <div className="flight-submenu" role="navigation" aria-label={en ? 'Flight records' : '飞行记录'}>
        <GlassMenu {...tabs} />
        <GlassButton
          size="lg"
          className="w-12 px-0!"
          aria-label={en ? 'Search flights' : '搜索航班'}
          onClick={() => {
            setCompact(true)
            onSearch()
          }}
        >
          <span className="end-symbol">
            <FlightSymbol name="magnifyingglass" />
          </span>
        </GlassButton>
      </div>
      <div className="dock-expand" inert={!compact}>
        <GlassButton
          size="lg"
          className="w-12 px-0! text-[#0066cc]! dark:text-[#43afff]!"
          aria-label={en ? 'Expand navigation' : '展开主菜单'}
          aria-expanded={false}
          onClick={(event) => toggleNavigation(event.detail === 0)}
        >
          <span className="end-symbol">
            <FlightSymbol name="airplane" />
          </span>
        </GlassButton>
      </div>
    </LiquidGlassDock>
  )
}
