'use client'

import { lazy, Suspense, type ComponentProps } from 'react'
import '@/app/(frontend)/flight-atlas.css'

const Atlas = lazy(() => import('../FlightAtlas'))

export default function AtlasView(props: ComponentProps<typeof Atlas>) {
  const frame = props.compact ? 'flight-atlas flight-atlas--compact' : 'flight-atlas'
  return (
    <Suspense fallback={<div className={frame} aria-busy="true" />}>
      <Atlas {...props} />
    </Suspense>
  )
}
