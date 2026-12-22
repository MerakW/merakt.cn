'use client'

import CountUp from '@/components/CountUp'
import Localized from '@/components/Localized'
import type { BoincStatsPayload } from '@/lib/boinc'
import { useEffect, useState } from 'react'

function formatInt(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return Math.round(value).toLocaleString('en-US')
}

function formatRank(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return `#${Math.round(value).toLocaleString('en-US')}`
}

function shortCpid(cpid: string): string {
  if (cpid.length <= 14) return cpid
  return `${cpid.slice(0, 6)}…${cpid.slice(-5)}`
}

function formatSyncTime(iso: string | null): string {
  if (!iso) return '—'
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Shanghai',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso))
  } catch {
    return iso.slice(5, 16).replace('T', ' ')
  }
}

export default function BoincLiveCard({ initialData }: { initialData: BoincStatsPayload }) {
  const [data, setData] = useState<BoincStatsPayload>(initialData)
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    const interval = setInterval(() => {
      void fetchLatest(false)
    }, 5 * 60 * 1000)
    return () => {
      clearInterval(interval)
    }
  }, [])

  async function fetchLatest(force: boolean) {
    if (force) setRefreshing(true)
    try {
      const res = await fetch(force ? '/api/boinc?refresh=1' : '/api/boinc', {
        cache: 'no-store',
      })
      if (!res.ok) return
      const next = (await res.json()) as BoincStatsPayload
      if (next && typeof next.cpid === 'string') {
        setData(next)
      }
    } catch {
      // Keep last known good telemetry on transient network error
    } finally {
      if (force) setRefreshing(false)
    }
  }

  const statusLabel =
    data.status === 'active'
      ? '@i18n:profile.boinc.statusActive@'
      : data.status === 'idle'
        ? '@i18n:profile.boinc.statusIdle@'
        : '@i18n:profile.boinc.statusUnavailable@'

  return (
    <Localized>
      <section className="bento-card bento-boinc" aria-labelledby="bento-boinc-heading">
        <div className="bento-boinc-header">
          <div className="bento-boinc-brand">
            <div className="bento-head-left">
              <span className="bento-live-pill" data-state={data.status}>
                <span className="bento-live-dot" aria-hidden="true" />
                <span>{statusLabel}</span>
              </span>
              <span className="bento-boinc-user-pill" data-i18n="off">
                BOINC · {data.username}
              </span>
            </div>
            <h2 id="bento-boinc-heading" data-i18n="off">{data.project}</h2>
            <p className="bento-sub">{'@i18n:profile.boinc.subtitle@'}</p>
          </div>
          <button
            type="button"
            className="bento-refresh-btn"
            onClick={() => void fetchLatest(true)}
            disabled={refreshing}
            aria-label="@i18n:profile.boinc.refresh@"
          >
            <span className="bento-refresh-icon" data-spinning={refreshing ? 'true' : undefined} aria-hidden="true">↻</span>
            <span>{refreshing ? '@i18n:profile.boinc.refreshing@' : '@i18n:profile.boinc.refresh@'}</span>
          </button>
        </div>

        <div className="bento-boinc-sheet">
          <div className="bento-boinc-metrics">
            <div className="bento-metric bento-metric-primary">
              <span className="bento-metric-label">{'@i18n:profile.boinc.totalCredit@'}</span>
              <strong className="bento-metric-value" data-i18n="off">
                <CountUp value={data.totalCredit} duration={1100} />
              </strong>
            </div>
            <div className="bento-metric">
              <span className="bento-metric-label">{'@i18n:profile.boinc.rac@'}</span>
              <strong className="bento-metric-value" data-i18n="off">
                <CountUp value={data.rac} duration={950} />
                {data.rac !== null && <small>/d</small>}
              </strong>
            </div>
            <div className="bento-metric">
              <span className="bento-metric-label">{'@i18n:profile.boinc.projectRank@'}</span>
              <strong className="bento-metric-value" data-i18n="off">
                <CountUp value={data.projectRank} prefix="#" duration={1050} />
              </strong>
            </div>
            <div className="bento-metric">
              <span className="bento-metric-label">
                {data.last28Credit !== null
                  ? '@i18n:profile.boinc.last28d@'
                  : '@i18n:profile.boinc.globalRank@'}
              </span>
              <strong className="bento-metric-value" data-i18n="off">
                {data.last28Credit !== null ? (
                  <CountUp value={data.last28Credit} prefix="+" duration={1050} />
                ) : (
                  <CountUp value={data.globalRank} prefix="#" duration={1050} />
                )}
              </strong>
            </div>
          </div>

          <div className="bento-boinc-foot">
            <span className="bento-cpid-pill" title={data.cpid} data-i18n="off">
              <span className="bento-cpid-tag">CPID</span>
              <code>{shortCpid(data.cpid)}</code>
            </span>

            <div className="bento-boinc-links">
              <span className="bento-sync-time">
                <time data-i18n="off">{formatSyncTime(data.lastCreditAt || data.fetchedAt)}</time>
              </span>
              <a
                className="bento-boinc-ext"
                href={data.profileUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {'@i18n:profile.boinc.profileLink@'} ↗
              </a>
            </div>
          </div>
        </div>
      </section>
    </Localized>
  )
}
