'use client'

import Localized from '@/components/Localized'
import { useEffect, useRef, useState } from 'react'

export type SwatchItem = {
  code: string
  name: string
  role: string
}

export default function RefColorSwatches({ swatches }: { swatches: readonly SwatchItem[] }) {
  const [copiedCode, setCopiedCode] = useState<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  async function copyHex(code: string) {
    try {
      await navigator.clipboard.writeText(code)
      setCopiedCode(code)
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => setCopiedCode(null), 1600)
    } catch {
      setCopiedCode(null)
    }
  }

  return (
    <Localized>
      <div className="profile-swatches">
        {swatches.map(swatch => {
          const isCopied = copiedCode === swatch.code
          return (
            <button
              key={swatch.code}
              type="button"
              className="profile-swatch"
              data-copied={isCopied ? 'true' : undefined}
              onClick={() => copyHex(swatch.code)}
              aria-label={`${swatch.code} · ${swatch.role}`}
            >
              <span
                className="profile-swatch-chip"
                style={{ backgroundColor: swatch.code }}
                aria-hidden="true"
              >
                <span className="profile-swatch-badge" data-i18n="off">
                  {isCopied ? 'COPIED' : 'COPY'}
                </span>
              </span>
              <span className="profile-swatch-meta">
                <strong data-i18n="off">{swatch.code}</strong>
                <span>{isCopied ? '@i18n:profile.copiedHex@' : swatch.name}</span>
                <small data-i18n="off">{swatch.role}</small>
              </span>
            </button>
          )
        })}
      </div>
    </Localized>
  )
}
