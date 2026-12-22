'use client'

import CountUp from '@/components/CountUp'
import Localized from '@/components/Localized'
import type { GitHubProfilePayload } from '@/lib/github-profile'
import { useEffect, useState } from 'react'

function formatShortDate(iso: string | null): string {
  if (!iso) return ''
  return iso.slice(0, 10).replaceAll('-', '.')
}

export default function GitHubLiveCard({ initialData }: { initialData: GitHubProfilePayload }) {
  const [data, setData] = useState<GitHubProfilePayload>(initialData)

  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const res = await fetch('/api/github', { cache: 'no-store' })
        if (!res.ok) return
        const next = (await res.json()) as GitHubProfilePayload
        if (next && typeof next.username === 'string') {
          setData(next)
        }
      } catch {
        // Keep last known snapshot
      }
    }, 10 * 60 * 1000)
    return () => clearInterval(timer)
  }, [])

  return (
    <Localized>
      <section className="bento-card bento-github" aria-labelledby="bento-github-heading">
        <div className="bento-github-head">
          <div>
            <h2 id="bento-github-heading">{'@i18n:profile.github.title@'}</h2>
            <span className="bento-mini-sub" data-i18n="off">
              @{data.username}
              {data.totalContributions !== null ? ` · ${data.totalContributions.toLocaleString('en-US')} commits/yr` : ''}
            </span>
          </div>
          <a
            className="bento-pill-link"
            href={data.profileUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-i18n="off"
          >
            GitHub ↗
          </a>
        </div>

        <dl className="bento-github-stats">
          <div>
            <dt>{'@i18n:profile.github.repos@'}</dt>
            <dd data-i18n="off"><CountUp value={data.publicRepos} duration={800} /></dd>
          </div>
          <div>
            <dt>{'@i18n:profile.github.followers@'}</dt>
            <dd data-i18n="off"><CountUp value={data.followers} duration={800} /></dd>
          </div>
          <div>
            <dt>{'@i18n:profile.github.stars@'}</dt>
            <dd data-i18n="off"><CountUp value={data.totalStars} duration={700} /></dd>
          </div>
        </dl>

        {data.contributions.length > 0 && (
          <div className="bento-github-heatmap" aria-label="@i18n:profile.github.contributions@">
            <div className="bento-heatmap-grid">
              {data.contributions.map(day => (
                <i
                  key={day.date}
                  className="bento-heatmap-cell"
                  data-level={day.level}
                  title={`${day.date} · L${day.level}`}
                />
              ))}
            </div>
          </div>
        )}

        {data.latestRepo ? (
          <a
            className="bento-github-repo"
            href={data.latestRepo.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span className="bento-mini-sub">{'@i18n:profile.github.latestPush@'}</span>
            <strong data-i18n="off">{data.latestRepo.name}</strong>
            <div className="bento-github-repo-meta" data-i18n="off">
              {data.latestRepo.language && <span>{data.latestRepo.language}</span>}
              {data.latestRepo.stars > 0 && <span>★ {data.latestRepo.stars}</span>}
              {data.latestRepo.pushedAt && <time>{formatShortDate(data.latestRepo.pushedAt)}</time>}
            </div>
          </a>
        ) : (
          <a
            className="bento-github-repo"
            href={data.profileUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>{'@i18n:profile.github.fallback@'} ↗</span>
          </a>
        )}
      </section>
    </Localized>
  )
}
