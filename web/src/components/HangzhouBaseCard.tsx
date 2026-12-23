'use client'

import Localized from '@/components/Localized'
import type { AviationWeatherPayload } from '@/lib/aviation-weather'
import { useEffect, useState } from 'react'

function formatHangzhouClock(now: Date): { time: string; date: string; isDay: boolean } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now)

  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '00'
  const hour = Number.parseInt(get('hour'), 10)
  return {
    time: `${get('hour')}:${get('minute')}:${get('second')}`,
    date: `${get('month')}.${get('day')}`,
    isDay: hour >= 6 && hour < 19,
  }
}

export default function HangzhouBaseCard({
  initialWeather,
  initialNowIso,
}: {
  initialWeather: AviationWeatherPayload
  initialNowIso: string
}) {
  const [weather, setWeather] = useState<AviationWeatherPayload>(initialWeather)
  const [clock, setClock] = useState(() => formatHangzhouClock(new Date(initialNowIso)))

  useEffect(() => {
    setClock(formatHangzhouClock(new Date()))
    const tick = setInterval(() => {
      setClock(formatHangzhouClock(new Date()))
    }, 1000)

    const loadMetar = async () => {
      try {
        const res = await fetch('/api/metar?station=ZSHC', { cache: 'no-store' })
        if (!res.ok) return
        const next = (await res.json()) as AviationWeatherPayload
        if (next && typeof next.station === 'string' && next.metarSummary) {
          setWeather(next)
        }
      } catch {
        // Keep last valid METAR
      }
    }

    const retryTimer = !initialWeather.metarSummary ? setTimeout(() => void loadMetar(), 1500) : null
    const weatherTimer = setInterval(() => void loadMetar(), 5 * 60 * 1000)

    return () => {
      clearInterval(tick)
      clearInterval(weatherTimer)
      if (retryTimer) clearTimeout(retryTimer)
    }
  }, [initialWeather.metarSummary])

  const summary = weather.metarSummary
  const category = summary?.flightCategory ?? 'UNKNOWN'

  return (
    <Localized>
      <div className="bento-base-stack">
        <section
          className="bento-card bento-mini bento-clock-card"
          data-day={clock.isDay ? 'true' : 'false'}
          aria-label="@i18n:profile.base.localTime@"
        >
          <div className="bento-mini-top">
            <span className="bento-mini-label">{'@i18n:profile.base.localTime@'}</span>
            <span className="bento-day-badge" data-day={clock.isDay ? 'true' : 'false'}>
              {clock.isDay ? '@i18n:profile.base.day@' : '@i18n:profile.base.night@'}
            </span>
          </div>
          <time className="bento-clock-digits" data-i18n="off">{clock.time}</time>
          <span className="bento-mini-sub" data-i18n="off">Hangzhou · UTC+8 · {clock.date}</span>
        </section>

        <section
          className="bento-card bento-mini bento-wx-card"
          aria-label="@i18n:profile.base.title@"
          title={weather.metarRaw || undefined}
        >
          <div className="bento-mini-top">
            <span className="bento-mini-label" data-i18n="off">ZSHC METAR</span>
            <span className="bento-wx-cat" data-category={category} data-i18n="off">
              {category !== 'UNKNOWN' ? category : 'LIVE'}
            </span>
          </div>
          {summary ? (
            <>
              <div className="bento-wx-headline" data-i18n="off">
                <strong>{summary.tempC !== null && summary.tempC !== undefined ? `${summary.tempC}°C` : '—'}</strong>
                <span>{summary.wind || 'CALM'}</span>
              </div>
              <span className="bento-mini-sub" data-i18n="off">
                {summary.qnh || (summary.qnhHpa ? `QNH ${summary.qnhHpa} hPa` : 'Hangzhou Xiaoshan')}
              </span>
            </>
          ) : (
            <span className="bento-mini-sub">{'@i18n:profile.base.weatherFallback@'}</span>
          )}
        </section>
      </div>
    </Localized>
  )
}
