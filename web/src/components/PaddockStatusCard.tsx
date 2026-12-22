'use client'

import CountUp from '@/components/CountUp'
import Localized from '@/components/Localized'
import type { PaddockStatusPayload } from '@/lib/paddock-status'
import { useEffect, useState } from 'react'

export default function PaddockStatusCard({ initialData }: { initialData: PaddockStatusPayload }) {
  const [data, setData] = useState<PaddockStatusPayload>(initialData)

  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const res = await fetch('/api/paddock-status', { cache: 'no-store' })
        if (!res.ok) return
        const next = (await res.json()) as PaddockStatusPayload
        if (next && Array.isArray(next.monitors)) {
          setData(next)
        }
      } catch {
        // Retain last valid status snapshot
      }
    }, 2 * 60 * 1000)
    return () => clearInterval(timer)
  }, [])

  const overallLabel =
    data.overall === 'operational'
      ? '@i18n:profile.status.operational@'
      : data.overall === 'degraded'
        ? '@i18n:profile.status.degraded@'
        : '@i18n:profile.status.unavailable@'

  return (
    <Localized>
      <section className="bento-card bento-status" aria-labelledby="bento-status-heading">
        <div className="bento-status-head">
          <div className="bento-status-title-group">
            <h2 id="bento-status-heading">{'@i18n:profile.status.title@'}</h2>
            <span className="bento-status-pill" data-state={data.overall}>
              <span className="bento-status-dot" aria-hidden="true" />
              <span>{overallLabel}</span>
            </span>
          </div>
          <a
            className="bento-status-link"
            href={data.statusUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            {'@i18n:profile.status.viewAll@'} ↗
          </a>
        </div>

        <div className="bento-status-summary">
          <div className="bento-status-stat">
            <strong data-i18n="off">
              {data.totalCount > 0 ? `${data.onlineCount}/${data.totalCount}` : '—'}
            </strong>
            <span>{'@i18n:profile.status.online@'}</span>
          </div>
          <div className="bento-status-stat">
            <strong data-i18n="off">
              <CountUp value={data.avgPingMs} suffix=" ms" duration={850} />
            </strong>
            <span>{'@i18n:profile.status.avgPing@'}</span>
          </div>
        </div>

        {data.monitors.length > 0 && (
          <ul className="bento-monitor-list">
            {data.monitors.slice(0, 5).map(monitor => (
              <li key={monitor.id} className="bento-monitor-row">
                <div className="bento-monitor-name">
                  <span className="bento-monitor-dot" data-state={monitor.status} aria-hidden="true" />
                  <span data-i18n="off">{monitor.name}</span>
                </div>
                <div className="bento-monitor-beats" aria-hidden="true">
                  {monitor.recentBeats.map((beat, idx) => (
                    <i key={idx} data-beat={beat} />
                  ))}
                </div>
                <span className="bento-monitor-ping" data-i18n="off">
                  {monitor.pingMs !== null ? `${monitor.pingMs}ms` : monitor.status === 'down' ? 'OFF' : '—'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Localized>
  )
}
