import { type ReactNode } from 'react'
import { airlineLogoURL } from '@/lib/assets'
import { flightIdentity } from '@/lib/flights/airlines'
import { aircraftFamily, flightCollection } from '@/lib/flights/collection'
import type { FlightLocation } from '@/lib/flights/explorer'
import { type flightSouvenirs, landingAirport, routeKey } from '@/lib/flights/souvenirs'
import type { Airport } from '@/lib/flights/types'
import AircraftPortrait from '../AircraftPortrait'
import ArrowIcon from '../ArrowIcon'
import FlightAtlas from './AtlasView'
import type { DisplayFlight } from '../FlightBoard'
import { useLocale, useTranslator } from '../Localized'
import Chevron from './Chevron'
import Horizon from './Horizon'
import Passport from './Passport'

type Focus = Pick<FlightLocation, 'airport' | 'route'>
type Props = {
  children: ReactNode
  flights: DisplayFlight[]
  matching: DisplayFlight[]
  stats: ReturnType<typeof flightSouvenirs>
  airports: Airport[]
  airportName: (code: string) => string
  focus: Focus
  onSelect: (choice: Focus) => void
  open: (flight: DisplayFlight) => void
  showInLog: (choice: Focus) => void
  explore: (options: FlightLocation) => void
  onAtlas: () => void
}

export default function Overview({
  children,
  flights,
  matching,
  stats,
  airports,
  airportName,
  focus,
  onSelect,
  open,
  showInLog,
  explore,
  onAtlas,
}: Props) {
  const en = useLocale() === 'en'
  const t = useTranslator()
  if (!flights.length) return <div className="wall solo">{children}</div>
  const km = Math.round(stats.totalKm)
  const laps = (km / 40075).toFixed(2)
  const fleet = flightCollection(flights).families.slice(0, 4)
  const routes = new Set(matching.map(routeKey)).size
  const hubs = stats.airports.slice(0, 2).map((a) => a.code)
  const count = (n: number, singular: string, plural: string, zh: string) =>
    en ? (n === 1 ? singular : plural) : zh
  return (
    <div className="wall">
      {children}
      <section className="tile chart">
        <header>
          <h2>
            <button className="card-head" onClick={onAtlas}>
              {en ? 'Route map' : '航线地图'}
              <Chevron />
            </button>
          </h2>
          <span>
            {routes} {count(routes, 'route', 'routes', '条航线')}
          </span>
        </header>
        <FlightAtlas
          compact
          flights={flights}
          airports={airports}
          airportName={airportName}
          {...focus}
          onSelect={onSelect}
        />
        <div className="map-options">
          {['', ...hubs].map((k) => (
            <button
              key={k}
              aria-pressed={(focus.airport || '') === k && !focus.route}
              onClick={() => onSelect(k ? { airport: k } : {})}
            >
              {k || (en ? 'All' : '全部')}
            </button>
          ))}
        </div>
      </section>
      <section className="tile distance">
        <Horizon />
        <div className="metric">
          <h2>{en ? 'Total distance' : '累计里程'}</h2>
          <strong>
            {km.toLocaleString('en-US')} <small>km</small>
          </strong>
          <span>{en ? laps + ' times around Earth' : '相当于绕地球 ' + laps + ' 圈'}</span>
        </div>
        <div className="stats">
          <button onClick={() => showInLog({})}>
            <b>{stats.count}</b>
            {count(stats.count, 'flight', 'flights', '航段')}
          </button>
          <button onClick={() => explore({ tab: 'airports' })}>
            <b>{stats.airports.length}</b>
            {count(stats.airports.length, 'airport', 'airports', '机场')}
          </button>
          <button onClick={() => explore({ tab: 'airlines' })}>
            <b>{stats.airlineCount}</b>
            {count(stats.airlineCount, 'airline', 'airlines', '航司')}
          </button>
        </div>
      </section>
      <section className="tile recent">
        <h2>
          <button className="card-head" onClick={() => showInLog(focus)}>
            {focus.airport || focus.route || (en ? 'Recent flights' : '最近飞行')}
            <Chevron />
          </button>
        </h2>
        {matching.slice(0, 4).map((item) => {
          const { airline, label } = flightIdentity(item)
          return (
            <button className="row" key={item.id} aria-haspopup="dialog" onClick={() => open(item)}>
              <time dateTime={item.date}>{item.date.slice(5).replace('-', '.')}</time>
              <span>
                {airline && <img src={airlineLogoURL(airline.icao)} alt="" />}
                {item.flightNumber || label}
              </span>
              <b>
                {item.from}
                <ArrowIcon />
                {landingAirport(item)}
              </b>
              <span>{item.aircraft?.replace(/^(Airbus|Boeing) /, '') || item.aircraftCode}</span>
            </button>
          )
        })}
        {!matching.length && <p className="empty-list">{t('ui.noMatchingFlightsTryADifferentYearOr')}</p>}
      </section>
      <button className="tile passport" onClick={() => explore({ tab: 'airports' })}>
        <span className="card-head">
          <span>{en ? 'Airport passport' : '机场护照'}</span>
          <Chevron />
        </span>
        {stats.airports[0] && <Passport airport={stats.airports[0]} />}
        <span className="passport-count">
          {stats.airports.length} {count(stats.airports.length, 'airport', 'airports', '座机场')}
        </span>
      </button>
      <section className="tile hangar">
        <h2>
          <button className="card-head" onClick={() => explore({ tab: 'aircraft' })}>
            {en ? 'My hangar' : '我的机库'}
            <Chevron />
          </button>
        </h2>
        <div>
          {fleet.map((r) => {
            const sample = flights.find((f) => aircraftFamily(f.aircraft)?.key === r.key)
            return (
              sample && (
                <button key={r.key} onClick={() => explore({ family: r.key })}>
                  <AircraftPortrait flight={sample} />
                  <span>
                    {r.maker} {r.key}
                    <small>
                      {r.count} {count(r.count, 'flight', 'flights', '次')}
                    </small>
                  </span>
                </button>
              )
            )
          })}
        </div>
      </section>
    </div>
  )
}
