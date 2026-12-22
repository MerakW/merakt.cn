'use client'

import Localized from '@/components/Localized'
import { useEffect, useRef, useState } from 'react'

export default function BlogCodeBlock({ code, language }: { code: string; language?: string }) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Localized>
      <div className="journal-code">
        <div className="journal-code-head">
          <span className="journal-code-lang" data-i18n="off">{language ? language.toUpperCase() : 'CODE'}</span>
          <button
            type="button"
            className="journal-code-copy"
            onClick={handleCopy}
            aria-live="polite"
          >
            {copied ? '@i18n:blog.copiedCode@' : '@i18n:blog.copyCode@'}
          </button>
        </div>
        <pre data-i18n="off"><code>{code}</code></pre>
      </div>
    </Localized>
  )
}
