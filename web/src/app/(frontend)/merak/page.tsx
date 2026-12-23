import BentoHeroCard from '@/components/BentoHeroCard'
import BoincLiveCard from '@/components/BoincLiveCard'
import CelestialProgressBars from '@/components/CelestialProgressBars'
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
    readThroughCache(`site:settings:merak:${envKey}`, 30_000, () =>
      payload.findGlobal({ slug: 'site-settings', overrideAccess: false, depth: 1 }),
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

  const configuredFurryMedia = (siteSettings as unknown as Record<string, unknown> | null)?.aboutFurryPhoto as
    | { url?: string | null; alt?: string | null; focalX?: number | null; focalY?: number | null }
    | null
    | undefined
  const furryShowcasePhoto =
    configuredFurryMedia && typeof configuredFurryMedia === 'object' && configuredFurryMedia.url
      ? {
          src: imageURL(configuredFurryMedia.url),
          alt: configuredFurryMedia.alt || 'Furry',
          focalX: configuredFurryMedia.focalX ?? 50,
          focalY: configuredFurryMedia.focalY ?? 22,
        }
      : previewPhotos[0]
        ? {
            src: previewPhotos[0].src,
            alt: previewPhotos[0].alt || 'Furry',
            focalX: previewPhotos[0].focalX,
            focalY: Math.min(previewPhotos[0].focalY, 24),
          }
        : null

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

                  <CelestialProgressBars
                    earthPct={earthPct}
                    moonPct={moonPct}
                    earthText={earthText}
                    moonText={moonText}
                    earthMiniLandPath={earthMiniLandPath}
                  />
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

          {/* Apple Keynote Personality Bento Row (distinct non-overlapping facets) */}
          <section className="bento-interests-mosaic" aria-label={profile.interestsHeading}>
            {/* Col 1-2 (2 rows): 4 Emoji Keyword Stack */}
            <div className="bento-micro bento-micro-words">
              <div className="bento-word-row">
                <strong className="kw-cobalt">{'@i18n:profile.keynote.kwDigital@'}</strong>
                <span className="bento-word-emoji" aria-hidden="true">📱</span>
              </div>
              <div className="bento-word-row">
                <strong className="kw-amber">{'@i18n:profile.keynote.kwPhoto@'}</strong>
                <span className="bento-word-emoji" aria-hidden="true">📷</span>
              </div>
              <div className="bento-word-row">
                <strong className="kw-tech" data-i18n="off">WMLS</strong>
                <span className="bento-word-emoji" aria-hidden="true">🥕</span>
              </div>
              <div className="bento-word-row">
                <strong className="kw-sky">{'@i18n:profile.keynote.kwTravel@'}</strong>
                <span className="bento-word-emoji" aria-hidden="true">🎒</span>
              </div>
            </div>

            {/* Col 3-5 (2 rows): Expanded Furry Photo Preview Tile (Admin-configurable via SiteSettings.aboutFurryPhoto) */}
            <Link className="bento-micro bento-micro-furry" href="/fursuitfriday" aria-label="Furry">
              {furryShowcasePhoto && (
                <img
                  src={furryShowcasePhoto.src}
                  alt={furryShowcasePhoto.alt}
                  loading="lazy"
                  decoding="async"
                  style={{ objectPosition: `${furryShowcasePhoto.focalX}% ${furryShowcasePhoto.focalY}%` }}
                />
              )}
              <span className="bento-furry-veil" aria-hidden="true" />
              <span className="bento-furry-arrow" aria-hidden="true">↗</span>
              <strong className="bento-furry-title" data-i18n="off">Furry</strong>
            </Link>

            {/* Col 6-9 (row 1): Aviation Bold Statement Strip with Detailed Apron Stand Blueprint */}
            <div className="bento-micro bento-micro-strip bento-strip-av">
              <svg className="bento-apron-bg" viewBox="0 0 460 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
                <defs>
                  <radialGradient id="apron-text-mask" cx="50%" cy="50%" r="44%">
                    <stop offset="0%" stopColor="black" stopOpacity="0.18" />
                    <stop offset="68%" stopColor="white" stopOpacity="0.72" />
                    <stop offset="100%" stopColor="white" stopOpacity="1" />
                  </radialGradient>
                  <mask id="apron-fade">
                    <rect width="460" height="100" fill="url(#apron-text-mask)" />
                  </mask>
                </defs>
                <g mask="url(#apron-fade)">
                  {/* Concrete apron slab joints */}
                  <g stroke="currentColor" strokeWidth="0.6" opacity="0.16">
                    <path d="M0 25H460M0 50H460M0 75H460M46 0V100M92 0V100M138 0V100M184 0V100M230 0V100M276 0V100M322 0V100M368 0V100M414 0V100" />
                  </g>
                  {/* Equipment Restraint Area (ERA) double-dashed safety envelope */}
                  <path
                    d="M36 12 H392 L418 32 V68 L392 88 H36 Q24 88 24 76 V24 Q24 12 36 12 Z"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1"
                    strokeDasharray="6 4"
                    opacity="0.34"
                  />
                  {/* Taxiway lead-in double centerline curving into stand */}
                  <path d="M0 84 Q56 84 96 50 L364 50" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.38" />
                  <path d="M0 84 Q56 84 96 50 L364 50" fill="none" stroke="currentColor" strokeWidth="0.7" strokeDasharray="3 3" opacity="0.55" />
                  {/* Multi-aircraft nose-wheel stop bars with type stencils */}
                  <g stroke="currentColor" strokeWidth="1.3" opacity="0.44">
                    <path d="M276 41V59 M304 39V61 M334 36V64" />
                  </g>
                  <g fill="currentColor" fontSize="6.5" fontFamily="monospace" fontWeight="600" opacity="0.44">
                    <text x="268" y="37">A320</text>
                    <text x="296" y="35">B738</text>
                    <text x="326" y="32">B77W</text>
                  </g>
                  {/* Whisper-soft top-down parked airliner blueprint silhouette */}
                  <path
                    d="M326 50 c-6-3-16-4-28-4 h-36 l-30-32 h-9 l15 32 h-32 l-12-13 h-6 l6 17 l-6 17 h6 l12-13 h32 l-15 32 h9 l30-32 h36 c12 0 22-1 28-4 z"
                    fill="currentColor"
                    opacity="0.09"
                    stroke="currentColor"
                    strokeWidth="0.9"
                    strokeOpacity="0.26"
                  />
                  {/* Passenger Boarding Bridge (PBB / Jetbridge) arm docked to L1 */}
                  <g stroke="currentColor" fill="none" opacity="0.36">
                    <rect x="336" y="6" width="22" height="10" rx="2" strokeWidth="1" />
                    <path d="M342 16 L312 39" strokeWidth="3.2" strokeLinecap="round" opacity="0.45" />
                    <path d="M342 16 L312 39" strokeWidth="1.2" strokeDasharray="2 2" />
                    <circle cx="312" cy="39" r="3" fill="currentColor" opacity="0.4" />
                  </g>
                  {/* Ramp stand number & taxiway designation */}
                  <rect x="382" y="39" width="28" height="22" rx="3" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.38" />
                  <text x="396" y="54" textAnchor="middle" fill="currentColor" fontSize="11.5" fontWeight="700" fontFamily="monospace" opacity="0.46">51</text>
                  <text x="40" y="25" fill="currentColor" fontSize="7" fontFamily="monospace" fontWeight="600" letterSpacing="1.2" opacity="0.38">APRON · ZSHC</text>
                </g>
              </svg>
              <span className="bento-strip-glyph kw-sky" aria-hidden="true">
                <PlaneIcon />
              </span>
              <h3>
                <em className="kw-sky">{'@i18n:profile.keynote.avPrefix@'}</em>
                {'@i18n:profile.keynote.avSuffix@'}
              </h3>
            </div>

            {/* Col 6-9 (row 2): F1 Tifosi Bold Statement Strip with Official Formula 1 SVG (inline, zero broken-CDN risk) */}
            <div className="bento-micro bento-micro-strip bento-strip-f1">
              <svg className="bento-f1-logo" viewBox="0 0 120 30" fill="none" aria-hidden="true">
                <path
                  d="M101.086812,30 L101.711812,30 L101.711812,27.106875 L101.722437,27.106875 L102.761812,30 L103.302437,30 L104.341812,27.106875 L104.352437,27.106875 L104.352437,30 L104.977437,30 L104.977437,26.25125 L104.063687,26.25125 L103.055562,29.18625 L103.044937,29.18625 L102.011187,26.25125 L101.086812,26.25125 L101.086812,30 Z M97.6274375,26.818125 L98.8136875,26.818125 L98.8136875,30 L99.4699375,30 L99.4699375,26.818125 L100.661812,26.818125 L100.661812,26.25125 L97.6274375,26.25125 L97.6274375,26.818125 Z M89.9999375,30 L119.999937,0 L101.943687,0 L71.9443125,30 L89.9999375,30 Z M85.6986875,13.065 L49.3818125,13.065 C38.3136875,13.065 36.3768125,13.651875 31.6361875,18.3925 C27.2024375,22.82625 20.0005625,30 20.0005625,30 L35.7324375,30 L39.4855625,26.246875 C41.9530625,23.779375 43.2255625,23.52375 48.4068125,23.52375 L75.2405625,23.52375 L85.6986875,13.065 Z M31.1518125,16.253125 C27.8774375,19.3425 20.7530625,26.263125 16.9130625,30 L-6.25e-05,30 C-6.25e-05,30 13.5524375,16.486875 21.0849375,9.0725 C28.8455625,1.685 32.7143125,0 46.9486875,0 L98.7643125,0 L87.5449375,11.21875 L48.0011875,11.21875 C37.9993125,11.21875 35.7518125,11.911875 31.1518125,16.253125 Z"
                  fill="#EE0000"
                />
              </svg>
              <h3>
                <em className="kw-ferrari">{'@i18n:profile.keynote.f1Prefix@'}</em>
                {' · '}
                {'@i18n:profile.keynote.f1Suffix@'}
              </h3>
            </div>

            {/* Col 10-12 (2 rows): Dynamic Sunset Aurora Infinite Progress Banner */}
            <div className="bento-micro bento-micro-sky">
              <div className="bento-sky-aurora" aria-hidden="true">
                <span className="bento-sky-orb bento-sky-orb-1" />
                <span className="bento-sky-orb bento-sky-orb-2" />
                <span className="bento-sky-orb bento-sky-orb-3" />
              </div>
              <div className="bento-micro-sky-content">
                <div className="bento-micro-sky-brand">
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M12 2.5 14.3 9.7 21.5 12 14.3 14.3 12 21.5 9.7 14.3 2.5 12 9.7 9.7 12 2.5Z" fill="currentColor" />
                  </svg>
                  <strong>{'@i18n:profile.keynote.mottoMain@'}</strong>
                </div>
                <span data-i18n="off">INFINITE PROGRESS</span>
              </div>
            </div>
          </section>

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
              <svg className="bento-constellation" viewBox="0 0 420 210" preserveAspectRatio="xMaxYMid meet">
                {/* Ambient twinkling background stars */}
                <circle className="bento-star s1" cx="48" cy="34" r="1.1" />
                <circle className="bento-star s2" cx="118" cy="142" r="1.2" />
                <circle className="bento-star s3" cx="164" cy="24" r="1.1" />
                <circle className="bento-star s4" cx="222" cy="168" r="1.2" />
                <circle className="bento-star s5" cx="292" cy="22" r="1.4" />
                <circle className="bento-star s6" cx="378" cy="160" r="1.2" />
                <circle className="bento-star s7" cx="404" cy="38" r="1.3" />
                <circle className="bento-star s8" cx="84" cy="96" r="1.0" />
                <circle className="bento-star s9" cx="198" cy="108" r="1.0" />
                <circle className="bento-star s10" cx="348" cy="134" r="1.1" />
                {/* Big Dipper (Ursa Major) positioned safely in the unobstructed right-upper sky */}
                <polyline
                  className="bento-dipper-line"
                  points="196,60 236,52 272,64 304,78 312,114 366,118 380,76 304,78"
                />
                {/* 7 Big Dipper stars */}
                <circle className="bento-dipper-star" cx="196" cy="60" r="2.1" />
                <circle className="bento-dipper-star" cx="236" cy="52" r="2.3" />
                <circle className="bento-dipper-star" cx="272" cy="64" r="2.3" />
                <circle className="bento-dipper-star" cx="304" cy="78" r="2.1" />
                <circle className="bento-dipper-star" cx="312" cy="114" r="2.2" />
                <circle className="bento-dipper-star" cx="380" cy="76" r="2.5" />
                {/* Merak (β Ursae Majoris · 天璇) highlighted */}
                <circle className="bento-merak-halo" cx="366" cy="118" r="10.5" />
                <circle className="bento-merak-star" cx="366" cy="118" r="3.5" />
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
