import { flightTime } from '@/lib/flights/display-time'
import { operationTimeline } from '@/lib/flights/operation-timeline'
import { landingAirport } from '@/lib/flights/souvenirs'
import Localized, { useLocale } from './Localized'
import AircraftPortrait from './AircraftPortrait'
import ArrowIcon from './ArrowIcon'
import Chevron from './flight-bento/Chevron'
import type { DisplayFlight } from './FlightBoard'

export default function FeaturedTicket({
  flight,
  airportName,
  onOpen,
  progress,
}: {
  flight: DisplayFlight
  airportName: (code: string) => string
  onOpen: (f: DisplayFlight) => void
  progress: number | null
}) {
  const en = useLocale() === 'en'
  const next = flight.state === 'planned'
  const from = flightTime(flight, 'departure'),
    to = flightTime(flight, 'arrival')
  const times = operationTimeline(flight)
  const deviation = times.arrivalDeviation === null ? null : Math.round(times.arrivalDeviation)
  const duration = times.airborne ?? times.total ?? (next ? times.scheduled : null)
  const label =
    times.airborne !== null
      ? en
        ? 'Airborne'
        : '空中时间'
      : next
        ? en
          ? 'Scheduled'
          : '计划时长'
        : en
          ? 'Block time'
          : '运行时间'
  const minutes = duration === null ? null : Math.round(duration)
  const city = (code: string, time: typeof from) => (
    <span>
      <b>{code}</b>
      <span className="jet-location">
        <span className="jet-city" title={airportName(code)}>
          {airportName(code)}
        </span>
        {time.clock !== '时间未记录' && <span title={time.label}>· {time.clock}</span>}
        {time === to && deviation !== null && deviation !== 0 && (
          <small className="jet-delay">
            {' '}
            {deviation > 0 ? '+' : ''}
            {deviation} min
          </small>
        )}
      </span>
    </span>
  )
  return (
    <Localized>
      <button className="tile jet" aria-haspopup="dialog" onClick={() => onOpen(flight)}>
        <span className="jet-head">
          <span>
            {progress !== null ? (en ? 'In flight' : '飞行中') : next ? 'ui.nextDeparture' : 'ui.latestArrival'}
          </span>
          <time dateTime={flight.dateHidden ? undefined : flight.date}>{flight.date.replaceAll('-', '.')}</time>
        </span>
        <span className="pair">
          {city(flight.from, from)}
          <ArrowIcon />
          {city(landingAirport(flight), to)}
        </span>
        <span className="jet-plane">
          <AircraftPortrait key={flight.id} flight={flight} animate />
        </span>
        <span className="jet-base">
          <strong>{flight.flightNumber || flight.airline}</strong>
          {(flight.aircraft || flight.aircraftCode) && (
            <span title={flight.registration}>{flight.aircraft || flight.aircraftCode}</span>
          )}
          {progress !== null ? (
            <span title={en ? 'Estimated progress' : '预计进度'}>{Math.floor(progress * 100)}%</span>
          ) : (
            minutes !== null && (
              <span title={label}>
                {Math.floor(minutes / 60)}h {String(minutes % 60).padStart(2, '0')}m
              </span>
            )
          )}
          <Chevron />
        </span>
      </button>
    </Localized>
  )
}
