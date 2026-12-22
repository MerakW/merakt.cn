'use client'

import Localized from '@/components/Localized'
import { imageURL } from '@/lib/assets'
import type { CurrentLocationInfo, ManualLocationOverride } from '@/lib/profile-location'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'

const QUICK_PRESETS = [
  { city: '杭州', iata: 'HGH', latitude: 30.2295, longitude: 120.4344, timeZone: 'Asia/Shanghai' },
  { city: '上海', iata: 'PVG', latitude: 31.1434, longitude: 121.8052, timeZone: 'Asia/Shanghai' },
  { city: '北京', iata: 'PEK', latitude: 40.0799, longitude: 116.6031, timeZone: 'Asia/Shanghai' },
  { city: '东京', iata: 'NRT', latitude: 35.7647, longitude: 140.3864, timeZone: 'Asia/Tokyo' },
  { city: '香港', iata: 'HKG', latitude: 22.3089, longitude: 113.9146, timeZone: 'Asia/Hong_Kong' },
  { city: '新加坡', iata: 'SIN', latitude: 1.3502, longitude: 103.9944, timeZone: 'Asia/Singapore' },
] as const

interface AirportOption {
  iata: string
  city: string
  name: string
  latitude: number
  longitude: number
  timeZone: string
}

function latLonToTile(lat: number, lon: number, zoom: number) {
  const clampedLat = Math.max(-85, Math.min(85, lat))
  const n = 2 ** zoom
  const x = ((lon + 180) / 360) * n
  const latRad = (clampedLat * Math.PI) / 180
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  return { x, y, n }
}

function formatLocationClock(now: Date, timeZone: string): { time: string; tzShort: string } {
  try {
    const time = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(now)
    const tzPart = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
    })
      .formatToParts(now)
      .find(p => p.type === 'timeZoneName')?.value
    return { time, tzShort: tzPart?.replace('GMT', 'UTC') || timeZone }
  } catch {
    return { time: '--:--:--', tzShort: 'UTC+8' }
  }
}

export default function WhereAmICard({
  initialLocation,
  autoLocation,
  initialNowIso,
  canEdit,
}: {
  initialLocation: CurrentLocationInfo
  autoLocation: CurrentLocationInfo
  initialNowIso: string
  canEdit: boolean
}) {
  const [loc, setLoc] = useState<CurrentLocationInfo>(initialLocation)
  const [clock, setClock] = useState(() => formatLocationClock(new Date(initialNowIso), initialLocation.timeZone))
  const [editing, setEditing] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [isDark, setIsDark] = useState(false)

  // Form state
  const [city, setCity] = useState(loc.city)
  const [iata, setIata] = useState(loc.iata)
  const [lat, setLat] = useState(String(loc.latitude))
  const [lon, setLon] = useState(String(loc.longitude))
  const [tz, setTz] = useState(loc.timeZone)
  const [note, setNote] = useState(loc.note || '')
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<AirportOption[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setMounted(true)
    const syncTheme = () => setIsDark(document.documentElement.dataset.theme === 'dark')
    syncTheme()
    const observer = new MutationObserver(syncTheme)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    setClock(formatLocationClock(new Date(), loc.timeZone))
    const timer = setInterval(() => {
      setClock(formatLocationClock(new Date(), loc.timeZone))
    }, 1000)
    return () => clearInterval(timer)
  }, [loc.timeZone])

  useEffect(() => {
    if (!editing) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditing(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [editing])

  useEffect(() => {
    if (!editing) return
    const q = searchQuery.trim()
    if (q.length < 2) {
      setSearchResults([])
      return
    }
    const controller = new AbortController()
    const timeout = setTimeout(async () => {
      try {
        const res = await fetch(`/api/airports?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        })
        if (!res.ok) return
        const data = (await res.json()) as { airports?: AirportOption[] } | AirportOption[]
        const list = Array.isArray(data) ? data : (data.airports ?? [])
        setSearchResults(list.slice(0, 5))
      } catch {
        // Ignore aborted searches
      }
    }, 180)
    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  }, [editing, searchQuery])

  const tileGrid = useMemo(() => {
    const zoom = 9
    const tilePx = 180
    const { x, y, n } = latLonToTile(loc.latitude, loc.longitude, zoom)
    const cx = Math.floor(x)
    const cy = Math.floor(y)
    const fracX = x - cx
    const fracY = y - cy
    const theme = isDark ? 'dark' : 'light'
    const tiles: Array<{ key: string; url: string; dx: number; dy: number }> = []
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const tx = ((cx + dx) % n + n) % n
        const ty = Math.max(0, Math.min(n - 1, cy + dy))
        tiles.push({
          key: `${zoom}-${tx}-${ty}-${theme}`,
          url: `/api/map-tile?z=${zoom}&x=${tx}&y=${ty}&theme=${theme}`,
          dx: dx + 2,
          dy: dy + 2,
        })
      }
    }
    return {
      tiles,
      tilePx,
      offsetX: -(2 * tilePx + fracX * tilePx),
      offsetY: -(2 * tilePx + fracY * tilePx),
    }
  }, [loc.latitude, loc.longitude, isDark])

  function openEditor() {
    setCity(loc.city)
    setIata(loc.iata)
    setLat(String(loc.latitude))
    setLon(String(loc.longitude))
    setTz(loc.timeZone)
    setNote(loc.note || '')
    setSearchQuery('')
    setSearchResults([])
    setError(null)
    setEditing(true)
  }

  function applyPreset(p: { city: string; iata: string; latitude: number; longitude: number; timeZone: string }) {
    setCity(p.city)
    setIata(p.iata)
    setLat(String(p.latitude))
    setLon(String(p.longitude))
    setTz(p.timeZone)
    setSearchResults([])
    setSearchQuery('')
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/profile-location', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'manual',
          city,
          iata,
          latitude: Number(lat),
          longitude: Number(lon),
          timeZone: tz,
          note,
        }),
      })
      if (!res.ok) {
        setError('@i18n:profile.where.saveError@')
        return
      }
      const saved = (await res.json()) as ManualLocationOverride
      setLoc({
        mode: 'manual',
        city: saved.city,
        iata: saved.iata || '',
        latitude: saved.latitude,
        longitude: saved.longitude,
        timeZone: saved.timeZone,
        isHomeBase: saved.iata === 'HGH' || saved.city === '杭州' || saved.city.toLowerCase() === 'hangzhou',
        note: saved.note,
        updatedAt: saved.updatedAt,
      })
      setEditing(false)
    } catch {
      setError('@i18n:profile.where.saveError@')
    } finally {
      setSaving(false)
    }
  }

  async function handleResetAuto() {
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/profile-location', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'auto' }),
      })
      if (!res.ok) {
        setError('@i18n:profile.where.saveError@')
        return
      }
      setLoc(autoLocation)
      setEditing(false)
    } catch {
      setError('@i18n:profile.where.saveError@')
    } finally {
      setSaving(false)
    }
  }

  const primaryLabel = loc.note || (loc.isHomeBase ? '@i18n:profile.where.base@' : loc.city)
  const secondaryLabel = loc.iata ? `${loc.city} · ${loc.iata}` : loc.city

  const editModal = editing ? (
    <Localized>
      <div
        className="bento-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="where-edit-title"
        onClick={e => {
          if (e.target === e.currentTarget) setEditing(false)
        }}
      >
        <form className="bento-modal-sheet" onSubmit={handleSave}>
          <div className="bento-modal-head">
            <h3 id="where-edit-title">{'@i18n:profile.where.edit@'}</h3>
            <button
              type="button"
              className="bento-modal-close"
              onClick={() => setEditing(false)}
              aria-label="@i18n:profile.where.cancel@"
            >
              ✕
            </button>
          </div>

          <div className="bento-modal-presets">
            <span className="bento-mini-sub">{'@i18n:profile.where.quickPick@'}</span>
            <div className="bento-preset-pills">
              {QUICK_PRESETS.map(p => (
                <button
                  key={p.iata}
                  type="button"
                  className="bento-preset-pill"
                  onClick={() => applyPreset(p)}
                  data-i18n="off"
                >
                  {p.city} · {p.iata}
                </button>
              ))}
            </div>
          </div>

          <div className="bento-modal-search">
            <input
              type="search"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="@i18n:profile.where.searchAirport@"
            />
            {searchResults.length > 0 && (
              <div className="bento-search-dropdown">
                {searchResults.map(a => (
                  <button
                    key={a.iata}
                    type="button"
                    onClick={() =>
                      applyPreset({
                        city: a.city,
                        iata: a.iata,
                        latitude: a.latitude,
                        longitude: a.longitude,
                        timeZone: a.timeZone || 'Asia/Shanghai',
                      })
                    }
                    data-i18n="off"
                  >
                    <strong>{a.iata}</strong>
                    <span>{a.city} · {a.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="bento-modal-grid">
            <label>
              <span>{'@i18n:profile.where.cityLabel@'}</span>
              <input value={city} onChange={e => setCity(e.target.value)} required maxLength={40} />
            </label>
            <label>
              <span>{'@i18n:profile.where.iataLabel@'}</span>
              <input value={iata} onChange={e => setIata(e.target.value.toUpperCase())} maxLength={4} />
            </label>
            <label>
              <span>{'@i18n:profile.where.latLabel@'}</span>
              <input type="number" step="0.0001" value={lat} onChange={e => setLat(e.target.value)} required />
            </label>
            <label>
              <span>{'@i18n:profile.where.lonLabel@'}</span>
              <input type="number" step="0.0001" value={lon} onChange={e => setLon(e.target.value)} required />
            </label>
            <label className="bento-modal-span-2">
              <span>{'@i18n:profile.where.tzLabel@'}</span>
              <input value={tz} onChange={e => setTz(e.target.value)} required />
            </label>
            <label className="bento-modal-span-2">
              <span>{'@i18n:profile.where.noteLabel@'}</span>
              <input
                value={note}
                onChange={e => setNote(e.target.value)}
                placeholder="@i18n:profile.where.notePlaceholder@"
                maxLength={60}
              />
            </label>
          </div>

          {error && <p className="bento-modal-error" role="alert">{error}</p>}

          <div className="bento-modal-actions">
            <button
              type="button"
              className="bento-modal-btn-secondary"
              onClick={handleResetAuto}
              disabled={saving}
            >
              {'@i18n:profile.where.resetAuto@'}
            </button>
            <div className="bento-modal-actions-right">
              <button
                type="button"
                className="bento-modal-btn-ghost"
                onClick={() => setEditing(false)}
              >
                {'@i18n:profile.where.cancel@'}
              </button>
              <button type="submit" className="bento-modal-btn-primary" disabled={saving}>
                {saving ? '@i18n:profile.where.saving@' : '@i18n:profile.where.save@'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </Localized>
  ) : null

  return (
    <Localized>
      <section className="bento-card bento-where" aria-labelledby="bento-where-heading">
        {/* Real City Street Map Tiles (iOS Find My Widget style) */}
        <div className="bento-where-map" aria-hidden="true">
          <div
            className="bento-where-tiles"
            style={{
              width: `${tileGrid.tilePx * 5}px`,
              height: `${tileGrid.tilePx * 5}px`,
              transform: `translate(${tileGrid.offsetX}px, ${tileGrid.offsetY}px)`,
            }}
          >
            {tileGrid.tiles.map(t => (
              <img
                key={t.key}
                src={t.url}
                alt=""
                width={tileGrid.tilePx}
                height={tileGrid.tilePx}
                loading="lazy"
                decoding="async"
                style={{
                  left: `${t.dx * tileGrid.tilePx}px`,
                  top: `${t.dy * tileGrid.tilePx}px`,
                  width: `${tileGrid.tilePx}px`,
                  height: `${tileGrid.tilePx}px`,
                }}
              />
            ))}
          </div>

          {/* Seamless Apple Find My Avatar Teardrop Pin */}
          <div className="bento-findmy-pin">
            <span className="bento-findmy-halo" />
            <div className="bento-findmy-drop">
              <svg className="bento-findmy-shape" viewBox="0 0 64 74" aria-hidden="true">
                <defs>
                  <clipPath id="bento-findmy-avatar-clip">
                    <circle cx="32" cy="32" r="26.5" />
                  </clipPath>
                </defs>
                <path
                  d="M32 71 C29.8 71 27.6 65.2 23 60.62 A30 30 0 1 1 41 60.62 C36.4 65.2 34.2 71 32 71 Z"
                  fill="#ffffff"
                />
                <circle cx="32" cy="32" r="26.5" fill="#e4eeff" />
                <image
                  href={imageURL('/identity/merak-avatar.webp')}
                  x="5.5"
                  y="5.5"
                  width="53"
                  height="53"
                  preserveAspectRatio="xMidYMid slice"
                  clipPath="url(#bento-findmy-avatar-clip)"
                />
              </svg>
            </div>
          </div>

          <div className="bento-where-veil" />
        </div>

        <div className="bento-where-top">
          <span id="bento-where-heading" className="bento-where-badge">
            {'@i18n:profile.where.title@'}
          </span>
          {canEdit && (
            <button
              type="button"
              className="bento-where-edit-btn"
              onClick={openEditor}
              aria-label="@i18n:profile.where.edit@"
            >
              {'@i18n:profile.where.edit@'}
            </button>
          )}
        </div>

        <div className="bento-where-bottom">
          <time className="bento-where-time" data-i18n="off" title={loc.timeZone}>
            {clock.time} · {clock.tzShort}
          </time>
          <strong className="bento-where-primary">{primaryLabel}</strong>
          <span className="bento-where-secondary" data-i18n="off">{secondaryLabel}</span>
        </div>
      </section>

      {mounted && editModal ? createPortal(editModal, document.body) : null}
    </Localized>
  )
}
