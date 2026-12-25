'use client'

import { GlassTabs } from '@/components/liquid-glass/glass-tabs'
import { useLocale } from '@/components/Localized'
import type { FlightView } from '@/lib/flights/explorer'
import FlightSymbol from './FlightSymbol'

const views = [
  ['overview', 'square.grid.2x2.fill', '总览', 'Overview'],
  ['logbook', 'book.closed.fill', '档案', 'Logbook'],
  ['collection', 'star.fill', '收藏', 'Collection'],
] as const

export type GlassMenuProps = {
  value: FlightView
  onChange: (view: FlightView) => void
}

export default function GlassMenu({ value, onChange }: GlassMenuProps) {
  const en = useLocale() === 'en'
  return (
    <GlassTabs
      aria-label={en ? 'Flight views' : '飞行视图'}
      size="lg"
      value={value === 'atlas' ? null : value}
      onValueChange={onChange}
      className="w-full [&_button]:flex-1 [&_button]:min-w-0 [&_button]:px-0 [&_button]:gap-0 [&_[aria-checked=true]]:text-[#0066cc] dark:[&_[aria-checked=true]]:text-[#50b3ff]"
      options={views.map(([view, icon, zh, english]) => {
        const label = en ? english : zh
        return {
          value: view,
          'aria-label': label,
          label: (
            <span className="view-choice">
              <span className="view-icon">
                <FlightSymbol name={icon} />
              </span>
              <span className="view-label">{label}</span>
            </span>
          ),
        }
      })}
    />
  )
}
