'use client'

import { useEffect, useState } from 'react'

export function usePublicSnapshot<T extends { fetchedAt: string; cached: boolean }>(
  initial: T, url: string, intervalMs: number,
): T {
  const [data, setData] = useState(initial)

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let retries = initial.cached ? [] : [2000, 8000]
    let missed = false
    setData(initial)

    function schedule() {
      timer = setTimeout(check, retries.shift() ?? intervalMs)
    }

    function resume() {
      if (missed && !document.hidden) void check()
    }

    async function check() {
      missed = document.hidden
      if (missed) return
      try {
        const response = await fetch(url, { cache: 'no-store', signal: controller.signal })
        if (!response.ok) return
        const next: T = await response.json()
        if (!next?.fetchedAt) return
        if (next.cached) retries = []
        setData(next)
      } catch {
        // Keep the last server snapshot while the browser is offline.
      } finally {
        if (!controller.signal.aborted) schedule()
      }
    }

    schedule()
    document.addEventListener('visibilitychange', resume)
    return () => {
      document.removeEventListener('visibilitychange', resume)
      clearTimeout(timer)
      controller.abort()
    }
  }, [initial, intervalMs, url])

  return data
}
