'use client'

import { useMemo } from 'react'
import Localized, { useLocale } from './Localized'
import AircraftPortrait from './AircraftPortrait'
import Chevron from './flight-bento/Chevron'
import Passport from './flight-bento/Passport'
import ArchiveTabs from './ArchiveTabs'
import ArrowIcon from './ArrowIcon'
import type { DisplayFlight } from './FlightBoard'
import type { Airport } from '@/lib/flights/types'
import { aircraftFamily, flightCollection, carrierCode as carrierOf } from '@/lib/flights/collection'
import { flightIdentity, airlines } from '@/lib/flights/airlines'
import { operationTimeline } from '@/lib/flights/operation-timeline'
import { filterFlights, indexFlights } from '@/lib/flights/explorer'
import { landingAirport, flightSouvenirs } from '@/lib/flights/souvenirs'
import { formatRegistration } from '@/lib/flights/registration'
import { airlineLogoURL, imageURL } from '@/lib/assets'
import '@/app/(frontend)/flight-collection.css'

export type CollectionSelection = {
  tab?: 'airports' | 'aircraft' | 'airlines' | 'airframes'
  airport?: string
  registration?: string
  family?: string
  carrier?: string
  alliance?: string
  maker?: string
  model?: string
}
type Props = {
  flights: DisplayFlight[]
  airports: Airport[]
  airportName: (code: string) => string
  selection: CollectionSelection
  onRoute: (route: string) => void
  onSelect: (value: CollectionSelection) => void
  onLogbook: (filter: CollectionSelection) => void
  onOpen: (flight: DisplayFlight) => void
}
const alliances = [
  { key: 'skyteam', label: '@i18n:ui.skyteam@' },
  { key: 'star', label: '@i18n:ui.starAlliance@' },
  { key: 'oneworld', label: '@i18n:ui.oneworld@' },
  { key: 'others', label: '@i18n:ui.otherAirlines@' },
]
const reg = (f: DisplayFlight) => formatRegistration(f.registration)

const dateLabel = (value: string) => value.replaceAll('-', '.')
function rank(values: string[]) {
  const counts = new Map<string, number>()
  for (const value of values.filter(Boolean)) counts.set(value, (counts.get(value) || 0) + 1)
  return [...counts]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
}

export default function FlightCollection({
  flights,
  airports,
  airportName,
  selection,
  onRoute,
  onSelect,
  onLogbook,
  onOpen,
}: Props) {
  const locale = useLocale(),
    en = locale === 'en'
  const text = (zh: string, english: string) => (en ? english : zh)
  const completed = useMemo(
    () =>
      flights
        .filter((f) => f.state === 'completed')
        .sort((a, b) => (a.departureUTC || a.date).localeCompare(b.departureUTC || b.date)),
    [flights],
  )
  const data = useMemo(() => flightCollection(completed), [completed])
  const souvenirs = useMemo(() => flightSouvenirs(completed, airports), [completed, airports])
  const tab = selection.tab || 'aircraft'
  const selected = Boolean(
    selection.airport || selection.registration || selection.family || selection.carrier || selection.model,
  )
  const index = useMemo(
    () => indexFlights(completed, airports, airportName, (v) => v),
    [completed, airports, airportName],
  )
  const records = filterFlights(index, selection)
    .reverse()
    .filter(
      (f) =>
        !selection.maker || selection.maker === 'all' || aircraftFamily(f.aircraft)?.maker === selection.maker,
    )
  const airborne = records.map((f) => operationTimeline(f).airborne)
  const totalMinutes =
    airborne.length && airborne.every((n) => n !== null)
      ? Math.round(airborne.reduce<number>((sum, n) => sum + (n || 0), 0))
      : 0
  const hasLogo = (code: string) => airlines.some((a) => a.icao === code)
  const title = selection.airport
    ? airportName(selection.airport)
    : selection.registration
      ? formatRegistration(selection.registration)
      : selection.model ||
        (selection.family
          ? `${selection.family} ${text('系列', 'family')}`
          : records[0]
            ? flightIdentity(records[0]).airline?.name || records[0].airline
            : selection.carrier)
  const base = {
    tab,
    ...(selection.maker && tab !== 'airlines' ? { maker: selection.maker } : {}),
    ...(selection.alliance && tab === 'airlines' ? { alliance: selection.alliance } : {}),
  }
  const routes = rank(records.map((f) => `${f.from} → ${landingAirport(f)}`))
  const registrations = rank(records.map(reg)),
    models = rank(records.map((f) => f.aircraft || ''))
  const relatedAirports = rank(records.flatMap((f) => [f.from, landingAirport(f)]))
  const carriers = rank(records.map((f) => carrierOf(f) || ''))
  const airframes = rank(completed.map(reg)).filter(
    (row) =>
      !selection.maker ||
      selection.maker === 'all' ||
      completed.some((f) => reg(f) === row.key && aircraftFamily(f.aircraft)?.maker === selection.maker),
  )
  const visit = souvenirs.airports.find((a) => a.code === selection.airport)
  const families = data.families.filter(
    (f) => !selection.maker || selection.maker === 'all' || selection.maker === f.maker,
  )
  const airlinesShown = data.carriers.filter(
    (c) => !selection.alliance || selection.alliance === 'all' || c.alliance === selection.alliance,
  )
  const flightCount = (count: number) => (
    <span data-i18n="off">
      {count} {text('航段', count === 1 ? 'flight' : 'flights')}
    </span>
  )
  const objectLink = (value: CollectionSelection, label: string, count: number) => (
    <button key={JSON.stringify(value)} onClick={() => onSelect(value)}>
      <span>{label}</span>
      <b>{count}</b>
      <ArrowIcon direction="up-right" />
    </button>
  )
  return (
    <Localized>
      <section className="flight-collection" aria-label={text('飞行收藏', 'Flight collection')}>
        <div className="record-toolbar gallery-tools">
          <ArchiveTabs
            className="record-switch"
            label={text('收藏分类', 'Collection categories')}
            value={tab}
            onChange={(value) => onSelect({ tab: value })}
            options={[
              { value: 'airports', label: text('机场', 'Airports') },
              { value: 'aircraft', label: text('机型', 'Aircraft') },
              { value: 'airlines', label: text('航司', 'Airlines') },
              { value: 'airframes', label: <span data-i18n="off">{text('注册号', 'Airframes')}</span> },
            ]}
          />

          {!selected && tab !== 'airports' && (
            <div
              className="collection-object-filters"
              role="group"
              aria-label={
                tab === 'airlines'
                  ? text('航空联盟', 'Airline alliance')
                  : text('飞机制造商', 'Aircraft manufacturer')
              }
            >
              <button
                aria-pressed={
                  !(tab === 'airlines' ? selection.alliance : selection.maker) ||
                  (tab === 'airlines' ? selection.alliance : selection.maker) === 'all'
                }
                onClick={() => onSelect({ tab })}
              >
                {text('全部', 'All')}
              </button>
              {tab === 'airlines'
                ? alliances.map((a) => (
                    <button
                      key={a.key}
                      aria-pressed={selection.alliance === a.key}
                      onClick={() => onSelect({ tab, alliance: a.key })}
                    >
                      {a.key === 'others' ? (
                        text('其他', 'Other')
                      ) : a.key === 'star' ? (
                        <>
                          <img
                            className="theme-logo-light"
                            src={imageURL('/collection-logos/star-wide.svg')}
                            alt={a.label}
                          />
                          <img
                            className="theme-logo-dark"
                            src={imageURL('/collection-logos/star-wide-dark.svg')}
                            alt={a.label}
                          />
                        </>
                      ) : (
                        <img src={imageURL(`/collection-logos/${a.key}.svg`)} alt={a.label} />
                      )}
                    </button>
                  ))
                : ['Airbus', 'Boeing', 'COMAC'].map((maker) => (
                    <button
                      key={maker}
                      aria-label={maker}
                      aria-pressed={selection.maker === maker}
                      onClick={() => onSelect({ tab, maker })}
                    >
                      <img src={imageURL(`/collection-logos/${maker}.svg`)} alt={maker} />
                    </button>
                  ))}
            </div>
          )}
        </div>
        <div className="gallery-stage">
          {selected ? (
            <article className="collection-dossier">
              <div className="collection-dossier-nav">
                <button onClick={() => onSelect(base)}>
                  <ArrowIcon direction="left" /> {text('返回收藏', 'Collection')}
                </button>
                <button onClick={() => onLogbook(selection)}>
                  {text('查看飞行档案', 'View logbook')} <ArrowIcon direction="up-right" />
                </button>
              </div>
              <div className="collection-profile">
                <header className="collection-dossier-heading">
                  <div>
                    <p className="collection-code">
                      {selection.airport ||
                        (selection.registration ? 'AIRFRAME' : selection.carrier || 'AIRCRAFT')}
                    </p>
                    <h2>{title}</h2>
                  </div>
                  {selection.carrier && hasLogo(selection.carrier) && (
                    <img src={airlineLogoURL(selection.carrier)} alt="" />
                  )}
                </header>
                {selection.airport ? (
                  <>
                    <p className="collection-airport-location">
                      {airports.find((a) => a.iata === selection.airport)?.name}
                    </p>
                    {visit && (
                      <Passport airport={visit} cityName={airports.find((a) => a.iata === visit.code)?.city} />
                    )}
                  </>
                ) : (
                  records.length > 0 && <AircraftPortrait flight={records[records.length - 1]} detailed animate />
                )}
                <dl className="collection-dossier-stats">
                  <div>
                    <dt>{text('飞行次数', 'Flights')}</dt>
                    <dd>{records.length}</dd>
                  </div>
                  {totalMinutes > 0 && (
                    <div>
                      <dt>{text('空中时间', 'Airborne')}</dt>
                      <dd>
                        {Math.floor(totalMinutes / 60)}h {totalMinutes % 60}m
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>{text('首次', 'First')}</dt>
                    <dd>{records[0] ? dateLabel(records[0].date) : '·'}</dd>
                  </div>
                  <div>
                    <dt>{text('最近', 'Latest')}</dt>
                    <dd>{records.at(-1) ? dateLabel(records.at(-1)!.date) : '·'}</dd>
                  </div>
                  {selection.airport && (
                    <>
                      <div>
                        <dt>{text('出发', 'Departures')}</dt>
                        <dd>{records.filter((f) => f.from === selection.airport).length}</dd>
                      </div>
                      <div>
                        <dt>{text('抵达', 'Arrivals')}</dt>
                        <dd>{records.filter((f) => landingAirport(f) === selection.airport).length}</dd>
                      </div>
                    </>
                  )}
                </dl>
              </div>
              {records.length ? (
                <>
                  <div className="collection-dossier-relations">
                    {models.length > 0 && (
                      <section>
                        <h3>{text('子型号', 'Models')}</h3>
                        <div className="collection-object-links">
                          {models.map((row) =>
                            objectLink(
                              { tab: 'aircraft', family: aircraftFamily(row.key)?.key, model: row.key },
                              row.key,
                              row.count,
                            ),
                          )}
                        </div>
                      </section>
                    )}
                    {!selection.registration && registrations.length > 0 && (
                      <section>
                        <h3>{text('具体飞机', 'Airframes')}</h3>
                        <div className="collection-object-links">
                          {registrations.map((row) =>
                            objectLink({ tab: 'airframes', registration: row.key }, row.key, row.count),
                          )}
                        </div>
                      </section>
                    )}
                    {!selection.carrier && carriers.length > 0 && (
                      <section>
                        <h3>{text('航司', 'Airlines')}</h3>
                        <div className="collection-object-links">
                          {carriers.map((row) =>
                            objectLink(
                              { tab: 'airlines', carrier: row.key },
                              flightIdentity(records.find((f) => carrierOf(f) === row.key)!).airline?.name ||
                                row.key,
                              row.count,
                            ),
                          )}
                        </div>
                      </section>
                    )}
                    {!selection.airport && (
                      <section>
                        <h3>{text('机场', 'Airports')}</h3>
                        <div className="collection-object-links">
                          {relatedAirports.map((row) =>
                            objectLink({ tab: 'airports', airport: row.key }, row.key, row.count),
                          )}
                        </div>
                      </section>
                    )}
                    <section>
                      <h3>{text('航线', 'Routes')}</h3>
                      <div className="collection-route-counts">
                        {routes.map((row) => (
                          <button key={row.key} onClick={() => onRoute(row.key.split(' → ').sort().join('–'))}>
                            {row.key}
                            <b>{row.count}</b>
                            <ArrowIcon direction="up-right" />
                          </button>
                        ))}
                      </div>
                    </section>
                  </div>
                  {selection.carrier && (
                    <section className="collection-liveries">
                      <h3>{text('机型与涂装', 'Aircraft & liveries')}</h3>
                      <div className="fleet-gallery">
                        {models.map((row) => {
                          const flight = records.find((f) => f.aircraft === row.key)!
                          return (
                            <button
                              className="fleet-card"
                              key={row.key}
                              onClick={() =>
                                onSelect({
                                  tab: 'aircraft',
                                  model: row.key,
                                  carrier: selection.carrier,
                                  alliance: selection.alliance,
                                })
                              }
                            >
                              <AircraftPortrait flight={flight} />
                              <span className="fleet-caption">
                                <strong>{row.key}</strong>
                                {flightCount(row.count)}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </section>
                  )}
                  <section className="collection-history">
                    <h3>{text('相遇记录', 'Encounters')}</h3>
                    {records.map((f, index) => {
                      const days = index
                        ? Math.round((Date.parse(f.date) - Date.parse(records[index - 1].date)) / 86400000)
                        : null
                      return (
                        <div key={String(f.id || `${f.date}:${f.from}:${landingAirport(f)}:${index}`)}>
                          {selection.registration && days !== null && (
                            <p className="collection-reunion">{text(`相隔 ${days} 天`, `${days} days later`)}</p>
                          )}
                          <button onClick={() => onOpen(f)}>
                            <time dateTime={f.date}>{dateLabel(f.date)}</time>
                            <strong>
                              {f.from} → {landingAirport(f)}
                            </strong>
                            <span>{flightIdentity(f).label}</span>
                            <ArrowIcon direction="up-right" />
                          </button>
                        </div>
                      )
                    })}
                  </section>
                </>
              ) : (
                <p className="empty-list">{text('暂无航段', 'No flights')}</p>
              )}
            </article>
          ) : tab === 'airports' ? (
            <div className="stamp-gallery">
              {souvenirs.airports.map((airport) => (
                <button
                  key={airport.code}
                  className="stamp-card"
                  onClick={() => onSelect({ tab, airport: airport.code })}
                  aria-label={
                    airportName(airport.code) +
                    ' ' +
                    airport.code +
                    ' · ' +
                    text('首次到访', 'First visit') +
                    ' ' +
                    dateLabel(airport.firstDate) +
                    ' · ' +
                    airport.count +
                    ' ' +
                    text('次起降', 'visits')
                  }
                >
                  <span className="gallery-title">
                    {airportName(airport.code)}
                    <Chevron />
                  </span>
                  <Passport
                    airport={airport}
                    cityName={airports.find((a) => a.iata === airport.code)?.city}
                    waves={false}
                  />
                  <span className="gallery-note">
                    {airport.count} {text('次起降', airport.count === 1 ? 'visit' : 'visits')}
                  </span>
                </button>
              ))}
            </div>
          ) : tab === 'airlines' ? (
            <div className="carrier-gallery">
              {airlinesShown.map((c) => (
                <button
                  key={c.key + ':' + c.alliance}
                  className="carrier-card"
                  onClick={() => onSelect({ tab, carrier: c.key, alliance: c.alliance })}
                >
                  <span className="gallery-title">
                    {hasLogo(c.key) ? (
                      <img className="carrier-mark" src={airlineLogoURL(c.key)} alt="" />
                    ) : (
                      <b>
                        {completed
                          .find((f) => carrierOf(f) === c.key)
                          ?.flightNumber?.match(/^[A-Z0-9]{2}(?=\d)/i)?.[0] || c.key}
                      </b>
                    )}
                    <Chevron />
                  </span>
                  <strong>{c.name}</strong>
                  <span className="fleet-caption">
                    <span>
                      {!hasLogo(c.key)
                        ? text('未分类', 'Unclassified')
                        : c.key === 'CXA' && c.alliance === 'others'
                          ? text('加入天合联盟前', 'Before joining SkyTeam')
                          : alliances.find((a) => a.key === c.alliance)?.label}
                    </span>
                    {flightCount(c.count)}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="fleet-gallery">
              {tab === 'aircraft'
                ? families.map((family) => {
                    const sample = flights.find((f) => aircraftFamily(f.aircraft)?.key === family.key)
                    return (
                      <button
                        key={family.key}
                        className="fleet-card"
                        onClick={() => onSelect({ ...base, family: family.key })}
                      >
                        <span className="gallery-title">
                          {family.maker} {family.key}
                          <Chevron />
                        </span>
                        <AircraftPortrait flight={sample || { aircraft: family.model }} />
                        <span className="fleet-caption">{flightCount(family.count)}</span>
                      </button>
                    )
                  })
                : airframes.map((row) => {
                    const f = completed.find((f) => reg(f) === row.key)!
                    return (
                      <button
                        className="fleet-card"
                        key={row.key}
                        onClick={() => onSelect({ ...base, registration: row.key })}
                      >
                        <span className="gallery-title">
                          {row.key}
                          <Chevron />
                        </span>
                        <span className="gallery-note">{flightIdentity(f).airline?.name || f.airline}</span>
                        <AircraftPortrait flight={f} />
                        <span className="fleet-caption">
                          <span>{f.aircraft || f.aircraftCode}</span>
                          {flightCount(row.count)}
                        </span>
                      </button>
                    )
                  })}
            </div>
          )}
          {!selected &&
            !(
              tab === 'airframes'
                ? airframes
                : tab === 'aircraft'
                  ? families
                  : tab === 'airlines'
                    ? airlinesShown
                    : souvenirs.airports
            ).length && <p className="empty-list">{text('暂无航段', 'No flights')}</p>}
        </div>
      </section>
    </Localized>
  )
}
