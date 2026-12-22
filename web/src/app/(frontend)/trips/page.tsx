import { translatedMetadata, getLocale } from '@/lib/i18n/server'
import { getPublicTrips } from '@/lib/trips-server'
import Localized from '@/components/Localized'
import TitleReveal from '@/components/TitleReveal'
import ArrowIcon from '@/components/ArrowIcon'
import Link from 'next/link'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  return translatedMetadata({
    title: '@i18n:trips.title@',
    description: '@i18n:trips.intro@',
    alternates: { canonical: '/trips' },
  })
}

export default async function TripsPage() {
  const locale = await getLocale()
  const trips = await getPublicTrips(locale)

  return (
    <Localized>
      <div className="trips-page">
        <header className="trips-heading">
          <p className="kicker">MERAK / JOURNEY DOSSIERS</p>
          <div className="trips-heading-row">
            <h1>
              <TitleReveal text="TRIPS" /> <em><TitleReveal text="& SECTORS." /></em>
            </h1>
            <p>{'@i18n:trips.intro@'}</p>
          </div>
        </header>

        {trips.length > 0 ? (
          <div className="trips-spreads">
            {trips.map((trip, index) => (
              <Link
                key={trip.id}
                href={`/trips/${encodeURIComponent(trip.slug)}`}
                className="trip-spread"
                data-reverse={index % 2 === 1 ? 'true' : undefined}
              >
                <div className="trip-spread-media">
                  {trip.cover && !trip.cover.video ? (
                    <img
                      data-i18n="off"
                      src={trip.cover.display}
                      width={trip.cover.width}
                      height={trip.cover.height}
                      alt={trip.cover.alt || trip.title}
                      loading={index === 0 ? 'eager' : 'lazy'}
                    />
                  ) : (
                    <div className="trip-spread-placeholder" aria-hidden="true">
                      <span>TRIP // {trip.slug.toUpperCase()}</span>
                    </div>
                  )}
                  {(trip.dateRange || trip.totalKm > 0) && (
                    <div className="trip-spread-telemetry" data-i18n="off">
                      {trip.dateRange && <span>{trip.dateRange}</span>}
                      {trip.totalKm > 0 && <b>{trip.totalKm.toLocaleString('en-US')} KM</b>}
                    </div>
                  )}
                </div>

                <div className="trip-spread-body">
                  {trip.routeSummary && (
                    <p className="trip-spread-route" data-i18n="off">{trip.routeSummary}</p>
                  )}
                  <h2 data-i18n="off">{trip.title}</h2>
                  {trip.description && <p className="trip-spread-desc" data-i18n="off">{trip.description}</p>}

                  <dl className="trip-spread-stats">
                    <div>
                      <dt>{'@i18n:nav.flights@'}</dt>
                      <dd data-i18n="off">{String(trip.flightCount).padStart(2, '0')}</dd>
                    </div>
                    <div>
                      <dt>{'@i18n:nav.fursuitFriday@'}</dt>
                      <dd data-i18n="off">{String(trip.albumCount).padStart(2, '0')}</dd>
                    </div>
                    <div>
                      <dt>{'@i18n:nav.journal@'}</dt>
                      <dd data-i18n="off">{String(trip.postCount).padStart(2, '0')}</dd>
                    </div>
                    {trip.totalKm > 0 && (
                      <div>
                        <dt>{'@i18n:trips.distanceLabel@'}</dt>
                        <dd data-i18n="off">{trip.totalKm.toLocaleString('en-US')} <small>KM</small></dd>
                      </div>
                    )}
                  </dl>

                  <span className="trip-spread-cta">
                    {'@i18n:trips.viewTrip@'} <ArrowIcon direction="right" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <section className="trips-empty">
            <h2>{'@i18n:trips.emptyTitle@'}</h2>
            <p>{'@i18n:trips.emptyLead@'}</p>
            <div className="trips-empty-links">
              <Link className="quiet-link" href="/flights">{'@i18n:ui.exploreTheFlightLog@'} →</Link>
              <Link className="quiet-link" href="/blog">{'@i18n:home.openJournal@'}</Link>
            </div>
          </section>
        )}
      </div>
    </Localized>
  )
}
