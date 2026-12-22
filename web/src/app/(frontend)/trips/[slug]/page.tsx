import { getLocale, getTranslator } from '@/lib/i18n/server'
import { getPublicTripDetail } from '@/lib/trips-server'
import { siteOrigin } from '@/lib/site-env'
import { imageURL } from '@/lib/assets'
import Localized from '@/components/Localized'
import TitleReveal from '@/components/TitleReveal'
import RouteMap from '@/components/RouteMap'
import FlightNumber from '@/components/FlightNumber'
import ArrowIcon from '@/components/ArrowIcon'
import Link from 'next/link'
import { notFound } from 'next/navigation'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const [locale, t] = await Promise.all([getLocale(), getTranslator()])
  const detail = await getPublicTripDetail(slug, locale)
  const origin = siteOrigin()
  const canonical = `${origin}/trips/${encodeURIComponent(slug)}`
  const ogImage = detail?.trip.cover && !detail.trip.cover.video
    ? (detail.trip.cover.display.startsWith('/') ? `${origin}${detail.trip.cover.display}` : detail.trip.cover.display)
    : imageURL('/social/paddock-og.png')

  return {
    title: detail ? detail.trip.title : t('trips.notFound'),
    description: detail?.trip.description || undefined,
    alternates: { canonical },
    openGraph: {
      title: detail?.trip.title || t('trips.notFound'),
      description: detail?.trip.description || undefined,
      url: canonical,
      images: [{ url: ogImage, width: 1200, height: 630 }],
    },
  }
}

export default async function TripDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const locale = await getLocale()
  const detail = await getPublicTripDetail(slug, locale)
  if (!detail) notFound()

  const { trip, flights, airports, albums, posts } = detail

  return (
    <Localized>
      <article className="trip-detail-page">
        <header className="trip-hero">
          <div className="trip-hero-inner">
            <div className="trip-hero-top">
              <Link className="trip-hero-back" href="/trips">
                ← {'@i18n:trips.back@'}
              </Link>
              <span className="trip-hero-kicker" data-i18n="off">
                TRIP DOSSIER // {trip.slug.toUpperCase()}
                {trip.dateRange ? ` · ${trip.dateRange}` : ''}
              </span>
            </div>

            <div className="trip-hero-grid">
              <div className="trip-hero-copy">
                {trip.routeSummary && (
                  <p className="trip-hero-route" data-i18n="off">{trip.routeSummary}</p>
                )}
                <h1 data-i18n="off"><TitleReveal text={trip.title} translateText={false} /></h1>
                {trip.description && (
                  <p className="trip-hero-lead" data-i18n="off">{trip.description}</p>
                )}

                <dl className="trip-hero-metrics">
                  <div>
                    <dt>{'@i18n:nav.flights@'}</dt>
                    <dd data-i18n="off">{String(flights.length).padStart(2, '0')}</dd>
                  </div>
                  {trip.totalKm > 0 && (
                    <div>
                      <dt>{'@i18n:trips.distanceLabel@'}</dt>
                      <dd data-i18n="off">{trip.totalKm.toLocaleString('en-US')} <small>KM</small></dd>
                    </div>
                  )}
                  <div>
                    <dt>{'@i18n:nav.fursuitFriday@'}</dt>
                    <dd data-i18n="off">{String(albums.length).padStart(2, '0')}</dd>
                  </div>
                  <div>
                    <dt>{'@i18n:nav.journal@'}</dt>
                    <dd data-i18n="off">{String(posts.length).padStart(2, '0')}</dd>
                  </div>
                </dl>
              </div>

              {trip.cover && !trip.cover.video && (
                <figure className="trip-hero-cover">
                  <img
                    data-i18n="off"
                    src={trip.cover.display}
                    width={trip.cover.width}
                    height={trip.cover.height}
                    alt={trip.cover.alt || trip.title}
                  />
                </figure>
              )}
            </div>
          </div>
        </header>

        {flights.length > 0 && (
          <section className="trip-section" aria-labelledby="trip-flights-heading">
            <div className="trip-section-head">
              <div>
                <p className="kicker">01 / FLIGHT SECTORS</p>
                <h2 id="trip-flights-heading">{'@i18n:trips.flightsHeading@'}</h2>
              </div>
              <Link className="quiet-link" href="/flights">
                {'@i18n:ui.exploreTheFlightLog@'} <ArrowIcon direction="up-right" />
              </Link>
            </div>

            {airports.length >= 2 && (
              <div className="trip-atlas-band">
                <RouteMap flights={flights} airports={airports} />
              </div>
            )}

            <ul className="trip-itinerary">
              {flights.map(flight => (
                <li key={flight.id}>
                  <Link href={`/flights?flight=${encodeURIComponent(String(flight.id))}`} className="trip-flight-strip">
                    <time data-i18n="off">{flight.date.replaceAll('-', '.')}</time>
                    <span className="trip-flight-carrier">
                      <FlightNumber flight={flight} />
                    </span>
                    <strong className="trip-flight-pair" data-i18n="off">
                      {flight.from} <ArrowIcon /> {flight.divertedTo || flight.to}
                    </strong>
                    <small className="trip-flight-craft" data-i18n="off">
                      {[flight.aircraft || flight.aircraftCode, flight.registration].filter(Boolean).join(' · ') || '—'}
                    </small>
                    <span className="trip-flight-go" aria-hidden="true">
                      <ArrowIcon direction="right" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {albums.length > 0 && (
          <section className="trip-section trip-contact-sheet" aria-labelledby="trip-albums-heading">
            <div className="trip-section-head">
              <div>
                <p className="kicker">02 / FURSUIT FRIDAY</p>
                <h2 id="trip-albums-heading">{'@i18n:trips.albumsHeading@'}</h2>
              </div>
              <Link className="quiet-link" href="/fursuitfriday">
                {'@i18n:nav.fursuitFriday@'} <ArrowIcon direction="up-right" />
              </Link>
            </div>

            <div className="trip-sheet-grid" data-count={albums.length}>
              {albums.map((album, index) => {
                const photo = album.photos.find(p => !p.video) || album.photos[0]
                return (
                  <Link
                    key={album.id}
                    href={`/fursuitfriday?album=${encodeURIComponent(album.slug)}`}
                    className={`trip-sheet-item${index === 0 && albums.length >= 2 ? ' is-lead' : ''}`}
                  >
                    <div className="trip-album-media">
                      {photo && !photo.video ? (
                        <img
                          data-i18n="off"
                          src={photo.display || photo.thumbnail}
                          width={photo.width}
                          height={photo.height}
                          alt={photo.alt || album.title}
                          loading="lazy"
                        />
                      ) : (
                        <div className="trip-album-video">{'@i18n:ui.video@'}</div>
                      )}
                    </div>
                    <div className="trip-sheet-caption">
                      <time data-i18n="off">{album.date.replaceAll('-', '.')}</time>
                      <strong data-i18n="off">{album.title}</strong>
                    </div>
                  </Link>
                )
              })}
            </div>
          </section>
        )}

        {posts.length > 0 && (
          <section className="trip-section" aria-labelledby="trip-posts-heading">
            <div className="trip-section-head">
              <div>
                <p className="kicker">03 / LOGBOOK</p>
                <h2 id="trip-posts-heading">{'@i18n:trips.postsHeading@'}</h2>
              </div>
              <Link className="quiet-link" href="/blog">
                {'@i18n:home.openJournal@'}
              </Link>
            </div>

            <div className="trip-ledger">
              {posts.map(post => (
                <Link
                  key={post.id}
                  href={`/blog/${encodeURIComponent(post.slug)}`}
                  className="trip-ledger-row"
                >
                  <time data-i18n="off">{post.date.slice(0, 10).replaceAll('-', '.')}</time>
                  <div>
                    <strong data-i18n="off">{post.title}</strong>
                    {post.excerpt && <p data-i18n="off">{post.excerpt}</p>}
                  </div>
                  <span>{'@i18n:ui.read@'} →</span>
                </Link>
              ))}
            </div>
          </section>
        )}
      </article>
    </Localized>
  )
}
