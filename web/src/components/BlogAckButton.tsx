'use client'

import Localized from '@/components/Localized'
import { useEffect, useState } from 'react'

export default function BlogAckButton({ slug, initialCount }: { slug: string; initialCount: number }) {
  const [count, setCount] = useState(initialCount)
  const [acked, setAcked] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    try {
      setAcked(localStorage.getItem(`merak-post-ack:${slug}`) === '1')
    } catch {
      // Ignore storage access errors in private browsing.
    }
  }, [slug])

  async function handleAck() {
    if (acked || sending) return
    setSending(true)
    setError(false)
    try {
      const res = await fetch('/api/paddock-signals/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'post-ack', slug }),
      })
      if (!res.ok) throw new Error('Failed')
      const data = (await res.json()) as { count?: number }
      if (typeof data.count === 'number') setCount(data.count)
      else setCount(c => c + 1)
      setAcked(true)
      try {
        localStorage.setItem(`merak-post-ack:${slug}`, '1')
      } catch {
        // Ignore storage errors.
      }
    } catch {
      setError(true)
    } finally {
      setSending(false)
    }
  }

  return (
    <Localized>
      <div className="journal-ack" data-acked={acked}>
        <div className="journal-ack-copy">
          <div className="journal-ack-freq" data-i18n="off">
            <i aria-hidden="true" />
            <span>118.200 MHz // TEAM RADIO #51</span>
          </div>
          <p>{acked ? '@i18n:blog.ackDoneHint@' : '@i18n:blog.ackPrompt@'}</p>
        </div>
        <button
          type="button"
          className="journal-ack-button"
          data-acked={acked}
          disabled={acked || sending}
          onClick={handleAck}
        >
          <span className="journal-ack-dot" aria-hidden="true" />
          <span>{acked ? '@i18n:blog.acked@' : sending ? '@i18n:blog.acking@' : '@i18n:blog.ackButton@'}</span>
          <strong data-i18n="off">{String(count).padStart(2, '0')}</strong>
        </button>
        {error && <span className="journal-ack-error" role="status">{'@i18n:blog.ackError@'}</span>}
      </div>
    </Localized>
  )
}
