import BentoHeroCard from '@/components/BentoHeroCard'
import BoincLiveCard from '@/components/BoincLiveCard'
import Comms from '@/components/Comms'
import CountUp from '@/components/CountUp'
import GitHubLiveCard from '@/components/GitHubLiveCard'
import HangzhouBaseCard from '@/components/HangzhouBaseCard'
import Localized from '@/components/Localized'
import PaddockStatusCard from '@/components/PaddockStatusCard'
import PlaneIcon from '@/components/PlaneIcon'
import WhereAmICard from '@/components/WhereAmICard'
import { imageURL } from '@/lib/assets'
import { fetchAviationWeather } from '@/lib/aviation-weather'
import { fetchBoincStats } from '@/lib/boinc'
import { getPublicEvents, type PublicEventItem } from '@/lib/events'
import { airportMap } from '@/lib/flights/airports'
import { getFlightPageData } from '@/lib/flights/page-data'
import { isFlightPublic, publicFlight } from '@/lib/flights/public'
import { flightSouvenirs } from '@/lib/flights/souvenirs'
import { getGallery } from '@/lib/gallery-server'
import { fetchGitHubProfile } from '@/lib/github-profile'
import { translatedNote, translatedPost } from '@/lib/i18n/content'
import { getLocale, translatedMetadata } from '@/lib/i18n/server'
import { fetchPaddockStatus } from '@/lib/paddock-status'
import { getPitLane } from '@/lib/pit-lane-server'
import { profile } from '@/lib/profile'
import { getManualLocation, type CurrentLocationInfo } from '@/lib/profile-location'
import { readThroughCache } from '@/lib/server-cache'
import { isBeta } from '@/lib/site-env'
import config from '@payload-config'
import { geoOrthographic, geoPath } from 'd3-geo'
import { headers } from 'next/headers'
import Link from 'next/link'
import { getPayload } from 'payload'
import { feature } from 'topojson-client'
import type { Topology } from 'topojson-specification'
import landTopology from 'world-atlas/land-110m.json'

const earthLand = feature(landTopology as unknown as Topology, landTopology.objects.land as never)
const earthProjection = geoOrthographic()
  .rotate([-115, -24])
  .translate([42, 34])
  .scale(22)
const earthLandPath = geoPath(earthProjection)(earthLand) || ''
const earthMiniProjection = geoOrthographic()
  .rotate([-115, -24])
  .translate([12, 12])
  .scale(10.5)
const earthMiniLandPath = geoPath(earthMiniProjection)(earthLand) || ''

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  return translatedMetadata({ title: '@i18n:profile.title@', alternates: { canonical: '/merak' } })
}

function formatEventWindow(event: PublicEventItem, locale: 'zh-CN' | 'en'): string {
  const intlLocale = locale === 'en' ? 'en-US' : 'zh-CN'
  try {
    const startFmt = new Intl.DateTimeFormat(intlLocale, {
      timeZone: event.timeZone || 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(event.start))
    const endFmt = new Intl.DateTimeFormat(intlLocale, {
      timeZone: event.timeZone || 'Asia/Shanghai',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(event.end))
    return `${startFmt} – ${endFmt} (${event.timeZone || 'Asia/Shanghai'})`
  } catch {
    return `${event.start.slice(0, 16).replace('T', ' ')}`
  }
}

export default async function ProfilePage() {
  const payload = await getPayload({ config })
  const requestHeaders = await headers()
  const { user } = await payload.auth({ headers: requestHeaders }).catch(() => ({ user: null }))
  const canEditLocation = Boolean(user)
  const envKey = isBeta ? 'beta' : 'prod'

  const [
    locale,
    events,
    boincStats,
    weather,
    paddockStatus,
    githubProfile,
    flightData,
    notes,
    pitLane,
    paddockCounts,
    manualLocation,
    siteSettings,
  ] = await Promise.all([
    getLocale(),
    getPublicEvents(),
    fetchBoincStats(),
    fetchAviationWeather({ station: 'ZSHC' }),
    fetchPaddockStatus(),
    fetchGitHubProfile(),
    getFlightPageData(),
    readThroughCache(`site:latest-note:${envKey}`, 30_000, () =>
      payload.find({ collection: 'notes', limit: 1, sort: '-date', depth: 0, overrideAccess: false }),
    ),
    getPitLane(payload),
    readThroughCache(`site:paddock-pulse:${envKey}`, 60_000, async () => {
      const [albumsCount, postsRes] = await Promise.all([
        payload.count({ collection: 'albums', overrideAccess: false }),
        payload.find({ collection: 'posts', limit: 1, sort: '-date', depth: 0, overrideAccess: false }),
      ])
      return {
        albums: albumsCount.totalDocs,
        posts: postsRes.totalDocs,
        latestPost: postsRes.docs[0] ?? null,
      }
    }),
    getManualLocation(),
    readThroughCache(`site:settings:${envKey}`, 30_000, () =>
      payload.findGlobal({ slug: 'site-settings', overrideAccess: false, depth: 0 }),
    ),
  ])
  const commitShort = (process.env.NEXT_PUBLIC_COMMIT_SHA || '').slice(0, 7).toUpperCase() || 'LOCAL'
  const isPitMode = siteSettings?.trackMode === 'pit'

  const galleryAlbums = await getGallery(locale)
  const previewPhotos = galleryAlbums
    .flatMap(album =>
      album.photos
        .filter(p => !p.video)
        .slice(0, 1)
        .map(photo => ({
          id: `${album.id}-${photo.id}`,
          src: photo.thumbnail,
          alt: photo.alt || album.title,
          title: album.title,
          focalX: photo.focalX ?? 50,
          focalY: photo.focalY ?? 50,
        })),
    )
    .slice(0, 3)

  const hasEvents = events.upcoming.length > 0 || events.past.length > 0
  const latestNote = translatedNote(notes.docs[0], locale)
  const latestPost = paddockCounts.latestPost ? translatedPost(paddockCounts.latestPost, locale) : null

  const visibleFlights = flightData.flights.filter(f => isFlightPublic(f)).map(publicFlight)
  const completedFlights = visibleFlights.filter(f => f.state === 'completed')
  const usedCodes = new Set(
    visibleFlights.flatMap(f => [f.from, f.to, f.divertedTo].filter(Boolean) as string[]),
  )
  const airports = [...usedCodes].flatMap(code => (airportMap.has(code) ? [airportMap.get(code)!] : []))
  const flightStats = flightSouvenirs(visibleFlights, airports)
  const latestFlight = [...completedFlights].sort((a, b) => b.date.localeCompare(a.date))[0]

  const currentCode = latestFlight?.divertedTo || latestFlight?.to || 'HGH'
  const currentAirport = airportMap.get(currentCode)
  const autoLocation: CurrentLocationInfo = {
    mode: 'auto',
    iata: currentAirport?.iata || 'HGH',
    city: currentAirport?.city || (locale === 'en' ? 'Hangzhou' : '杭州'),
    latitude: currentAirport?.latitude ?? 30.2295,
    longitude: currentAirport?.longitude ?? 120.4344,
    timeZone: currentAirport?.timeZone || 'Asia/Shanghai',
    isHomeBase: currentCode === 'HGH',
    arrivedFrom: latestFlight?.from || undefined,
    arrivedDate: latestFlight?.date || undefined,
  }
  const currentLocation: CurrentLocationInfo = manualLocation
    ? {
        mode: 'manual',
        iata: manualLocation.iata || '',
        city: manualLocation.city,
        latitude: manualLocation.latitude,
        longitude: manualLocation.longitude,
        timeZone: manualLocation.timeZone,
        isHomeBase:
          manualLocation.iata === 'HGH' ||
          manualLocation.city === '杭州' ||
          manualLocation.city.toLowerCase() === 'hangzhou',
        note: manualLocation.note,
        updatedAt: manualLocation.updatedAt,
      }
    : autoLocation

  const nowIso = new Date().toISOString()

  return (
    <Localized>
      <div className="profile-page profile-bento-page">
        <div className="bento-wall">
          {/* Portrait Showcase */}
          <figure className="bento-card bento-portrait">
            <div className="bento-portrait-head">
              <span className="bento-portrait-title" data-i18n="off">Merak · #51</span>
              <span className="bento-portrait-sub">{'@i18n:ui.merakAlwaysMovingForward@'}</span>
            </div>
            <div className="bento-portrait-frame">
              <img
                src={imageURL('/identity/merak-avatar.webp')}
                width={600}
                height={600}
                alt="@i18n:ui.meraksBlueAndWhiteFoxCharacter2@"
              />
            </div>
            <figcaption className="bento-portrait-foot">
              <a className="bento-pill-link" href="/card">{'@i18n:ui.myDigitalCard@'} →</a>
            </figcaption>
          </figure>

          {/* Where is Merak (Real Map + Live Clock + Edit) */}
          <WhereAmICard
            initialLocation={currentLocation}
            autoLocation={autoLocation}
            initialNowIso={nowIso}
            canEdit={canEditLocation}
          />

          {/* Stacked Live Clock + ZSHC METAR */}
          <HangzhouBaseCard initialWeather={weather} initialNowIso={nowIso} />

          {/* Deep Blue BOINC Asteroids@home Card */}
          <BoincLiveCard initialData={boincStats} />

          {/* Animated Centerpiece Hero */}
          <BentoHeroCard
            lead={profile.lead}
            tags={profile.tags}
            cityLabel={currentLocation.iata}
          />

          {/* Flighty / Jumpseat Passport Card */}
          <Link className="bento-card bento-flights" href="/flights" aria-label="@i18n:profile.flights.title@">
            {(() => {
              const earthLaps = flightStats.totalKm / 40075
              const moonRatio = flightStats.totalKm / 384400
              const earthPct = Math.max(8, Math.min(100, earthLaps * 100))
              const moonPct = Math.max(6, Math.min(100, moonRatio * 100))
              const earthText = earthLaps >= 1 ? earthLaps.toFixed(1) : earthLaps.toFixed(2)
              const moonText = moonRatio >= 0.1 ? moonRatio.toFixed(1) : moonRatio.toFixed(2)
              const lapProgress = Math.max(0.1, Math.min(1, earthLaps >= 1 ? earthLaps % 1 || 1 : earthLaps))
              const frontArcLen = 84
              const frontProgress = Math.min(1, lapProgress * 2)
              const dashOffset = Math.round(frontArcLen * (1 - frontProgress))
              return (
                <>
                  <div className="bento-passport-head">
                    <div className="bento-passport-title">
                      <strong>{'@i18n:profile.flights.passportTitle@'}</strong>
                      <span>{'@i18n:profile.flights.passportSub@'}</span>
                    </div>
                    <div className="bento-passport-globe" aria-hidden="true">
                      <svg className="bento-earth-svg" viewBox="0 0 84 68">
                        <defs>
                          <clipPath id="bento-globe-clip">
                            <circle cx="42" cy="34" r="21.5" />
                          </clipPath>
                          <radialGradient id="bento-ocean-grad" cx="34%" cy="28%" r="74%">
                            <stop offset="0%" stopColor="#67d1ff" />
                            <stop offset="50%" stopColor="#2563eb" />
                            <stop offset="100%" stopColor="#0b1f5c" />
                          </radialGradient>
                          <linearGradient id="bento-land-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor="#86efac" />
                            <stop offset="100%" stopColor="#16a34a" />
                          </linearGradient>
                          <radialGradient id="bento-globe-shade" cx="30%" cy="26%" r="72%">
                            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
                            <stop offset="55%" stopColor="#ffffff" stopOpacity="0" />
                            <stop offset="88%" stopColor="#020617" stopOpacity="0.34" />
                            <stop offset="100%" stopColor="#7dd3fc" stopOpacity="0.22" />
                          </radialGradient>
                        </defs>

                        {/* 1. Back half of orbital ellipse + back-pass dot (physically BEHIND Earth) */}
                        <g transform="translate(42 34) rotate(-18)">
                          <path className="bento-orbit-back" d="M -36 0 A 36 11 0 0 1 36 0" />
                          <circle className="bento-orbit-dot" r="2.2" fill="#ffffff" opacity="0">
                            <animateMotion
                              dur="7.5s"
                              repeatCount="indefinite"
                              keyPoints="0;0;1"
                              keyTimes="0;0.5;1"
                              calcMode="linear"
                              path="M 36 0 A 36 11 0 0 0 -36 0"
                            />
                            <animate
                              attributeName="opacity"
                              dur="7.5s"
                              repeatCount="indefinite"
                              values="0;0;0.85;0.85;0"
                              keyTimes="0;0.495;0.505;0.995;1"
                            />
                          </circle>
                        </g>

                        {/* 2. Real 3D Orthographic Earth Globe */}
                        <circle cx="42" cy="34" r="21.5" fill="url(#bento-ocean-grad)" />
                        <g clipPath="url(#bento-globe-clip)">
                          <path d={earthLandPath} fill="url(#bento-land-grad)" opacity="0.94" />
                        </g>
                        <circle cx="42" cy="34" r="21.5" fill="url(#bento-globe-shade)" />

                        {/* 3. Front half of orbital ellipse + progress arc + front-pass dot (physically IN FRONT of Earth) */}
                        <g transform="translate(42 34) rotate(-18)">
                          <path className="bento-orbit-track" d="M 36 0 A 36 11 0 0 1 -36 0" />
                          <path
                            className="bento-orbit-progress"
                            d="M -36 0 A 36 11 0 0 0 36 0"
                            stroke="#7dd3fc"
                            strokeDasharray={frontArcLen}
                            style={{ '--orbit-offset': dashOffset } as React.CSSProperties}
                          />
                          <circle className="bento-orbit-dot" r="2.2" fill="#ffffff">
                            <animateMotion
                              dur="7.5s"
                              repeatCount="indefinite"
                              keyPoints="0;1;1"
                              keyTimes="0;0.5;1"
                              calcMode="linear"
                              path="M -36 0 A 36 11 0 0 0 36 0"
                            />
                            <animate
                              attributeName="opacity"
                              dur="7.5s"
                              repeatCount="indefinite"
                              values="1;1;0;0"
                              keyTimes="0;0.495;0.505;1"
                            />
                          </circle>
                        </g>
                      </svg>
                    </div>
                  </div>

                  <div className="bento-passport-main">
                    <div className="bento-passport-col">
                      <span className="bento-passport-label" data-i18n="off">FLIGHTS</span>
                      <strong className="bento-passport-big" data-i18n="off">
                        <CountUp value={flightStats.count} duration={1100} />
                      </strong>
                    </div>
                    <div className="bento-passport-col">
                      <span className="bento-passport-label" data-i18n="off">DISTANCE</span>
                      <strong className="bento-passport-big" data-i18n="off">
                        <CountUp value={Math.round(flightStats.totalKm)} duration={2300} />
                        <small>km</small>
                      </strong>
                    </div>
                  </div>

                  <div className="bento-celestial-bars">
                    <div className="bento-celestial-bar">
                      <span
                        className="bento-celestial-fill"
                        style={{ '--fill-pct': `${earthPct.toFixed(1)}%` } as React.CSSProperties}
                        aria-hidden="true"
                      />
                      <span className="bento-celestial-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24">
                          <defs>
                            <clipPath id="bento-mini-earth-clip">
                              <circle cx="12" cy="12" r="10.4" />
                            </clipPath>
                            <radialGradient id="bento-mini-ocean" cx="34%" cy="28%" r="74%">
                              <stop offset="0%" stopColor="#67d1ff" />
                              <stop offset="52%" stopColor="#2563eb" />
                              <stop offset="100%" stopColor="#0b1f5c" />
                            </radialGradient>
                            <linearGradient id="bento-mini-land" x1="0%" y1="0%" x2="100%" y2="100%">
                              <stop offset="0%" stopColor="#86efac" />
                              <stop offset="100%" stopColor="#16a34a" />
                            </linearGradient>
                            <radialGradient id="bento-mini-shade" cx="30%" cy="26%" r="72%">
                              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.24" />
                              <stop offset="55%" stopColor="#ffffff" stopOpacity="0" />
                              <stop offset="88%" stopColor="#020617" stopOpacity="0.32" />
                              <stop offset="100%" stopColor="#7dd3fc" stopOpacity="0.25" />
                            </radialGradient>
                          </defs>
                          <circle cx="12" cy="12" r="10.4" fill="url(#bento-mini-ocean)" />
                          <g clipPath="url(#bento-mini-earth-clip)">
                            <path d={earthMiniLandPath} fill="url(#bento-mini-land)" opacity="0.95" />
                          </g>
                          <circle cx="12" cy="12" r="10.4" fill="url(#bento-mini-shade)" />
                        </svg>
                      </span>
                      <span className="bento-celestial-text">
                        <b data-i18n="off">{earthText}x</b> {'@i18n:profile.flights.aroundWorld@'}
                      </span>
                    </div>

                    <div className="bento-celestial-bar">
                      <span
                        className="bento-celestial-fill bento-celestial-fill-2"
                        style={{ '--fill-pct': `${moonPct.toFixed(1)}%` } as React.CSSProperties}
                        aria-hidden="true"
                      />
                      <span className="bento-celestial-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24">
                          <defs>
                            <radialGradient id="bento-mini-moon" cx="32%" cy="28%" r="74%">
                              <stop offset="0%" stopColor="#f8fafc" />
                              <stop offset="55%" stopColor="#cbd5e1" />
                              <stop offset="100%" stopColor="#64748b" />
                            </radialGradient>
                          </defs>
                          <circle cx="12" cy="12" r="10.4" fill="url(#bento-mini-moon)" />
                          <circle cx="8.4" cy="9.2" r="2.2" fill="#64748b" opacity="0.45" />
                          <circle cx="15.2" cy="8.4" r="1.4" fill="#64748b" opacity="0.38" />
                          <circle cx="13.8" cy="15.2" r="2.5" fill="#475569" opacity="0.42" />
                          <circle cx="7.8" cy="15.4" r="1.1" fill="#475569" opacity="0.35" />
                        </svg>
                      </span>
                      <span className="bento-celestial-text">
                        <b data-i18n="off">{moonText}x</b> {'@i18n:profile.flights.toMoon@'}
                      </span>
                    </div>
                  </div>
                </>
              )
            })()}

            <dl className="bento-passport-row">
              <div>
                <dt data-i18n="off">AIRPORTS</dt>
                <dd data-i18n="off"><CountUp value={flightStats.airports.length} duration={1000} /></dd>
              </div>
              <div>
                <dt data-i18n="off">AIRLINES</dt>
                <dd data-i18n="off"><CountUp value={flightStats.airlineCount} duration={1000} /></dd>
              </div>
              {latestFlight && (
                <div>
                  <dt data-i18n="off">LATEST</dt>
                  <dd className="bento-passport-route" data-i18n="off">
                    {latestFlight.from}→{latestFlight.to}
                  </dd>
                </div>
              )}
            </dl>

            <div className="bento-passport-cta">
              <span>{'@i18n:profile.flights.allStats@'}</span>
              <span aria-hidden="true">›</span>
            </div>
          </Link>

          {/* Fursuit Friday 3-Photo Visual Showcase (Apple Image Playground style) */}
          <Link className="bento-card bento-gallery" href="/fursuitfriday" aria-labelledby="bento-gallery-heading">
            <div className="bento-gallery-head">
              <h2 id="bento-gallery-heading">{'@i18n:profile.gallery.title@'}</h2>
              <span className="bento-pill-link">
                {'@i18n:profile.gallery.viewAll@'} ({galleryAlbums.length}) →
              </span>
            </div>
            <div className="bento-gallery-strip">
              {previewPhotos.map(photo => (
                <figure key={photo.id} className="bento-gallery-thumb">
                  <img
                    src={photo.src}
                    alt={photo.alt}
                    loading="lazy"
                    decoding="async"
                    style={{ objectPosition: `${photo.focalX}% ${photo.focalY}%` }}
                  />
                </figure>
              ))}
            </div>
          </Link>

          {/* Live Uptime Kuma Infrastructure Status */}
          <PaddockStatusCard initialData={paddockStatus} />

          {/* Live GitHub Activity */}
          <GitHubLiveCard initialData={githubProfile} />

          {/* Simulated Tower Terminal + Paddock Live Telemetry (non-interactive, with Easter egg hints) */}
          <section className="bento-card bento-pulse" aria-labelledby="bento-pulse-heading">
            <div className="bento-pulse-head">
              <h2 id="bento-pulse-heading">{'@i18n:profile.paddock.title@'}</h2>
              <span className="bento-pulse-flag" data-mode={isPitMode ? 'pit' : 'green'}>
                <i aria-hidden="true" />
                {isPitMode ? '@i18n:profile.paddock.livePit@' : '@i18n:profile.paddock.liveGreen@'}
              </span>
            </div>

            <div className="bento-term" aria-hidden="true" data-i18n="off">
              <div className="bento-term-bar">
                <span className="bento-term-dots">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="bento-term-title">tower@merakt.cn</span>
              </div>
              <div className="bento-term-body">
                <p><span className="t-prompt">$</span> paddock status --live</p>
                <p><span className="t-key">BUILD</span>   {commitShort} · {isPitMode ? 'IN PIT' : 'GREEN FLAG'}</p>
                <p><span className="t-key">BASE</span>    {currentLocation.iata || 'HGH'} · {weather.metarSummary?.flightCategory || 'VFR'}</p>
                <p><span className="t-key">FLIGHT</span>  {flightStats.count} legs · {Math.round(flightStats.totalKm).toLocaleString('en-US')} km</p>
                <p><span className="t-key">BOINC</span>   {boincStats.status === 'active' ? 'COMPUTING' : 'STANDBY'} · {boincStats.username}</p>
                <p><span className="t-key">UPTIME</span>  {paddockStatus.totalCount > 0 ? `${paddockStatus.onlineCount}/${paddockStatus.totalCount} online` : 'SYNCING'}</p>
                <p><span className="t-key">RADIO</span>   FORZA FERRARI #51</p>
                <p className="t-egg"><span className="t-prompt">›</span> tip: press ⌘K for Tower<span className="t-cursor" /></p>
              </div>
            </div>

            <dl className="bento-pulse-grid">
              <Link href="/fursuitfriday" className="bento-pulse-stat">
                <dt>{'@i18n:profile.paddock.albums@'}</dt>
                <dd data-i18n="off"><CountUp value={paddockCounts.albums} duration={1350} /></dd>
              </Link>
              <Link href="/blog" className="bento-pulse-stat">
                <dt>{'@i18n:profile.paddock.posts@'}</dt>
                <dd data-i18n="off"><CountUp value={paddockCounts.posts} duration={1100} /></dd>
              </Link>
              <Link href="/pit-lane" className="bento-pulse-stat">
                <dt>{'@i18n:profile.paddock.friends@'}</dt>
                <dd data-i18n="off"><CountUp value={pitLane.length} duration={1100} /></dd>
              </Link>
            </dl>

            {latestPost && (
              <Link className="bento-pulse-latest" href={`/blog/${latestPost.slug}`}>
                <span className="bento-mini-sub">{'@i18n:profile.paddock.latestPost@'}</span>
                <strong data-i18n="off">{latestPost.title}</strong>
              </Link>
            )}
          </section>

          {/* Team Radio Bento Card — Strictly matching site TR broadcast popup */}
          <section className="bento-card bento-radio" aria-labelledby="bento-radio-heading">
            <div className="bento-tr-broadcast">
              <h2 id="bento-radio-heading" data-i18n="off">
                <span>MERAK</span>
                <br />
                RADIO
              </h2>
              <div className="bento-tr-signal">
                <b data-i18n="off">51</b>
                <img src={imageURL('/team-logos/ferrari-hq.svg')} width={52} height={60} alt="Ferrari" />
              </div>
              <div className="bento-tr-wave" aria-hidden="true">
                {[22, 34, 42, 46, 36, 44, 34, 28, 22].map((height, i) => (
                  <span
                    key={i}
                    style={
                      {
                        '--wave-height': `${height}%`,
                        '--wave-delay': `${i * 0.18}s`,
                      } as React.CSSProperties
                    }
                  >
                    <i />
                    <i />
                  </span>
                ))}
              </div>
            </div>

            <blockquote className="bento-tr-quote" data-i18n={latestNote ? 'off' : undefined}>
              {latestNote ? `“${latestNote.text}”` : '@i18n:profile.radio.empty@'}
            </blockquote>

            <footer className="bento-tr-foot">
              <time data-i18n="off">
                {latestNote?.date ? latestNote.date.slice(0, 10).replaceAll('-', '.') : 'STANDBY'}
              </time>
              <span data-i18n="off">TEAM RADIO</span>
            </footer>
          </section>

          {/* Animated Starry Night Origin Card (Big Dipper · β UMa Merak) */}
          <section className="bento-card bento-origin" aria-labelledby="bento-origin-heading">
            <div className="bento-starfield" aria-hidden="true">
              <svg className="bento-constellation" viewBox="0 0 420 210" preserveAspectRatio="xMidYMid slice">
                {/* Ambient twinkling background stars */}
                <circle className="bento-star s1" cx="38" cy="36" r="1.2" />
                <circle className="bento-star s2" cx="92" cy="158" r="1.4" />
                <circle className="bento-star s3" cx="152" cy="28" r="1.1" />
                <circle className="bento-star s4" cx="212" cy="176" r="1.3" />
                <circle className="bento-star s5" cx="274" cy="26" r="1.5" />
                <circle className="bento-star s6" cx="348" cy="166" r="1.2" />
                <circle className="bento-star s7" cx="392" cy="48" r="1.4" />
                <circle className="bento-star s8" cx="64" cy="108" r="1.0" />
                <circle className="bento-star s9" cx="188" cy="96" r="1.1" />
                <circle className="bento-star s10" cx="318" cy="118" r="1.2" />
                {/* Big Dipper (Ursa Major) constellation lines */}
                <polyline
                  className="bento-dipper-line"
                  points="132,76 176,66 218,80 256,96 266,138 326,144 342,96 256,96"
                />
                {/* 7 Big Dipper stars */}
                <circle className="bento-dipper-star" cx="132" cy="76" r="2.2" />
                <circle className="bento-dipper-star" cx="176" cy="66" r="2.4" />
                <circle className="bento-dipper-star" cx="218" cy="80" r="2.4" />
                <circle className="bento-dipper-star" cx="256" cy="96" r="2.1" />
                <circle className="bento-dipper-star" cx="266" cy="138" r="2.3" />
                <circle className="bento-dipper-star" cx="342" cy="96" r="2.6" />
                {/* Merak (β Ursae Majoris · 天璇) highlighted */}
                <circle className="bento-merak-halo" cx="326" cy="144" r="11" />
                <circle className="bento-merak-star" cx="326" cy="144" r="3.6" />
              </svg>
            </div>
            <div className="bento-origin-top">
              <span className="bento-origin-badge" data-i18n="off">β URSÆ MAJORIS · 天璇</span>
              <h2 id="bento-origin-heading">{profile.origin}</h2>
              <p className="bento-body-copy">{profile.originText}</p>
            </div>
            <dl className="bento-specs">
              {profile.basics.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          {/* Comms / Find Me Tile */}
          <section className="bento-card bento-comms" aria-labelledby="bento-comms-heading">
            <div className="bento-comms-head">
              <h2 id="bento-comms-heading">{profile.findHeading}</h2>
              <p className="bento-sub">{profile.findLead}</p>
            </div>
            <Comms />
          </section>

          {/* Interests 2x2 Tile */}
          <section className="bento-card bento-interests" aria-labelledby="bento-interests-heading">
            <h2 id="bento-interests-heading">{profile.interestsHeading}</h2>
            <div className="bento-interests-grid">
              {profile.interests.map(([name, description], i) => (
                <article className="bento-interest-item" key={name}>
                  <span className="bento-interest-icon" aria-hidden="true">
                    {i === 1 ? <PlaneIcon /> : ['✦', '', '⌘', 'F1'][i]}
                  </span>
                  <h3>{name}</h3>
                  <p>{description}</p>
                </article>
              ))}
            </div>
          </section>

          {/* Workbench / Projects Tile */}
          <section className="bento-card bento-projects" aria-labelledby="profile-projects-heading">
            <div className="bento-projects-head">
              <h2 id="profile-projects-heading">{'@i18n:profile.projectsHeading@'}</h2>
              <span className="bento-mini-sub" data-i18n="off">WORKBENCH / LAB</span>
            </div>
            <div className="bento-projects-grid">
              {profile.projects.map(item => (
                <article className="bento-project-item" key={item.name}>
                  <span className="bento-project-tag" data-i18n="off">{item.tag}</span>
                  <h3 data-i18n="off">{item.name}</h3>
                  <p>{item.description}</p>
                  {item.external ? (
                    <a className="bento-pill-link" href={item.href} target="_blank" rel="noopener noreferrer">
                      {'@i18n:profile.visitProject@'} ↗
                    </a>
                  ) : (
                    <Link className="bento-pill-link" href={item.href}>
                      {'@i18n:profile.visitProject@'} →
                    </Link>
                  )}
                </article>
              ))}
            </div>
          </section>

          {/* Paddock Calendar / Events (optional) */}
          {hasEvents && (
            <section id="events" className="bento-card bento-events" aria-labelledby="profile-events-heading">
              <div className="profile-section-head">
                <div>
                  <h2 id="profile-events-heading">{'@i18n:profile.eventsHeading@'}</h2>
                </div>
                <a className="journal-rss-link" href="/events.ics">
                  {'@i18n:profile.subscribeEvents@'} (.ICS) ↓
                </a>
              </div>
              {events.upcoming.length > 0 && (
                <div className="profile-events-list">
                  {events.upcoming.map(event => (
                    <article
                      key={event.id}
                      className="profile-event-card"
                      data-cancelled={event.cancelled ? 'true' : undefined}
                    >
                      <div className="profile-event-meta">
                        <time data-i18n="off">{formatEventWindow(event, locale)}</time>
                        {event.cancelled && <span className="profile-event-cancelled">{'@i18n:flightStatus.cancelled@'}</span>}
                      </div>
                      <div>
                        <h3 data-i18n="off">{event.title}</h3>
                        {event.location && <p className="profile-event-loc" data-i18n="off">{event.location}</p>}
                        {event.description && <p data-i18n="off">{event.description}</p>}
                      </div>
                      <div className="profile-event-actions">
                        <a className="quiet-link" href={`/events.ics?slug=${encodeURIComponent(event.slug)}`}>
                          {'@i18n:profile.addToCalendar@'} (.ics) ↓
                        </a>
                        {event.url && (
                          <a className="quiet-link" href={event.url} target="_blank" rel="noopener noreferrer">
                            {'@i18n:profile.eventDetails@'} ↗
                          </a>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
              {events.past.length > 0 && (
                <details className="profile-past-events">
                  <summary>{'@i18n:profile.pastEvents@'} ({events.past.length})</summary>
                  <div className="profile-events-list">
                    {events.past.map(event => (
                      <article key={event.id} className="profile-event-card is-past">
                        <time data-i18n="off">{formatEventWindow(event, locale)}</time>
                        <div>
                          <h3 data-i18n="off">{event.title}</h3>
                          {event.location && <p className="profile-event-loc" data-i18n="off">{event.location}</p>}
                        </div>
                      </article>
                    ))}
                  </div>
                </details>
              )}
            </section>
          )}
        </div>
      </div>
    </Localized>
  )
}
