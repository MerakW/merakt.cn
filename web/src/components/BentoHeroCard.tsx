'use client'

import Localized from '@/components/Localized'
import Link from 'next/link'
import { useRef } from 'react'

export default function BentoHeroCard({
  lead,
  tags,
  cityLabel,
}: {
  lead: string
  tags: readonly string[]
  cityLabel: string
}) {
  const ref = useRef<HTMLElement | null>(null)

  function handlePointerMove(e: React.PointerEvent<HTMLElement>) {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const x = ((e.clientX - rect.left) / rect.width) * 100
    const y = ((e.clientY - rect.top) / rect.height) * 100
    el.style.setProperty('--mx', `${x.toFixed(1)}%`)
    el.style.setProperty('--my', `${y.toFixed(1)}%`)
  }

  function handlePointerLeave() {
    const el = ref.current
    if (!el) return
    el.style.setProperty('--mx', '50%')
    el.style.setProperty('--my', '40%')
  }

  return (
    <Localized>
      <header
        ref={ref}
        className="bento-card bento-hero"
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
      >
        <div className="bento-hero-aurora" aria-hidden="true">
          <span className="bento-hero-orb bento-hero-orb-1" />
          <span className="bento-hero-orb bento-hero-orb-2" />
          <span className="bento-hero-orb bento-hero-orb-3" />
          <span className="bento-hero-spotlight" />
        </div>

        <div className="bento-hero-inner">
          <span className="bento-hero-eyebrow" data-i18n="off">
            <i className="bento-hero-eyebrow-dot" aria-hidden="true" />
            {cityLabel} · DIGITAL PADDOCK
          </span>
          <h1 data-i18n="off">Meet Merak.</h1>
          <p className="bento-hero-lead">{lead}</p>
          <div className="profile-tags">
            {tags.map(tag => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
          <div className="bento-hero-actions">
            <Link className="bento-hero-btn" href="/flights">{'@i18n:home.flights@'}</Link>
            <Link className="bento-hero-btn bento-hero-btn-ghost" href="/fursuitfriday">
              {'@i18n:nav.fursuitFriday@'} →
            </Link>
          </div>
        </div>
      </header>
    </Localized>
  )
}
