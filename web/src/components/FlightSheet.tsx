'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useLocale, useTranslator } from './Localized'
import AircraftPortrait from './AircraftPortrait'
import FlightNumber from './FlightNumber'
import RouteMap from './RouteMap'
import type { DisplayFlight } from './FlightBoard'
import type { Airport } from '@/lib/flights/types'
import { flightIdentity } from '@/lib/flights/airlines'
import { aircraftFamily, carrierCode } from '@/lib/flights/collection'
import { operationTimeline, localOperationTime } from '@/lib/flights/operation-timeline'
import '@/app/(frontend)/flight-sheet.css'

type Filter = { airport?: string; registration?: string; family?: string; model?: string; carrier?: string }
export default function FlightSheet({
  flight: f,
  airports,
  airportName,
  onClose,
  onExplore,
}: {
  flight: DisplayFlight
  airports: Airport[]
  airportName: (code: string) => string
  onClose: () => void
  onExplore: (filter: Filter) => void
}) {
  const t = useTranslator()
  const english = useLocale() === 'en'
  const text = (zh: string, en: string) => (english ? en : zh)
  const dialog = useRef<HTMLDialogElement>(null)
  const [closing, setClosing] = useState(false)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const drag = useRef<number | null>(null)
  const [offset, setOffset] = useState(0)
  const timeline = operationTimeline(f)
  const identity = flightIdentity(f)
  const destination = f.divertedTo || f.to
  const arrivalZone = f.divertedTo ? airports.find((a) => a.iata === destination)?.timeZone : f.arrivalTimeZone
  const zones = [f.departureTimeZone, f.departureTimeZone, arrivalZone, arrivalZone]
  const eventNames = [
    text('推出', 'Gate out'),
    text('起飞', 'Takeoff'),
    text('接地', 'Touchdown'),
    text('靠桥', 'Gate in'),
  ]
  const segmentNames = [text('滑出', 'Taxi out'), text('空中', 'Airborne'), text('滑入', 'Taxi in')]
  const missing = text('未记录', 'Not recorded')
  const minutes = (n: number | null) => (n === null ? missing : `${Math.round(n)} min`)
  const close = () => {
    if (closeTimer.current) return
    setClosing(true)
    closeTimer.current = setTimeout(onClose, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220)
  }
  useEffect(() => {
    const element = dialog.current
    const focus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    element?.showModal()
    return () => {
      if (closeTimer.current) clearTimeout(closeTimer.current)
      element?.close()
      document.body.style.overflow = overflow
      focus?.focus({ preventScroll: true })
    }
  }, [])
  const explore = (filter: Filter) => onExplore(filter)
  const schedule = (side: 'departure' | 'arrival') => {
    const local = side === 'departure' ? f.departureLocal : f.arrivalLocal
    const clock = side === 'departure' ? f.departureClock : f.arrivalClock
    return f.dateHidden
      ? `${f.date} ${clock || missing}`
      : local?.replace('T', ' ') || (side === 'departure' ? f.date : missing)
  }
  const states = {
    completed: text('已完成', 'Completed'),
    planned: text('计划', 'Planned'),
    cancelled: text('已取消', 'Cancelled'),
    unconfirmed: text('待确认', 'Unconfirmed'),
  }
  return (
    <dialog
      ref={dialog}
      className="flight-sheet"
      aria-labelledby="flight-sheet-title"
      data-closing={closing}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div className="flight-sheet-panel" style={{ '--sheet-drag': `${offset}px` } as CSSProperties}>
        <header
          className="flight-sheet-toolbar"
          onPointerDown={(event) => {
            if (event.target instanceof Element && event.target.closest('button')) return
            if (matchMedia('(max-width: 700px)').matches) {
              drag.current = event.clientY
              event.currentTarget.setPointerCapture(event.pointerId)
            }
          }}
          onPointerMove={(event) => {
            if (drag.current !== null) setOffset(Math.max(0, event.clientY - drag.current))
          }}
          onPointerUp={() => {
            if (offset > 100) close()
            drag.current = null
            setOffset(0)
          }}
          onPointerCancel={() => {
            drag.current = null
            setOffset(0)
          }}
        >
          <span className="flight-sheet-grip" aria-hidden="true" />
          <span>{text('航班详情', 'Flight details')}</span>
          <button autoFocus type="button" onClick={close} aria-label={text('关闭详情', 'Close details')}>
            ×
          </button>
        </header>
        <div className="flight-sheet-scroll">
          <AircraftPortrait flight={f} detailed animate />
          <div className="flight-sheet-copy">
            <div className="flight-sheet-identity">
              <FlightNumber flight={f} />
              <span>{states[f.state]}</span>
            </div>
            <h2 id="flight-sheet-title" className="flight-sheet-route">
              <button onClick={() => explore({ airport: f.from })}>
                <strong>{f.from}</strong>
                <span>{airportName(f.from)}</span>
              </button>
              <span aria-hidden="true">→</span>
              <button onClick={() => explore({ airport: destination })}>
                <strong>{destination}</strong>
                <span>{airportName(destination)}</span>
              </button>
            </h2>
            {f.divertedTo && (
              <p className="flight-sheet-diversion">
                {text('备降，原定目的地', 'Diverted, scheduled destination')}{' '}
                <button onClick={() => explore({ airport: f.to })}>
                  {airportName(f.to)} · {f.to}
                </button>
              </p>
            )}
            <dl className="flight-sheet-schedule">
              <div>
                <dt>{text('计划出发', 'Scheduled departure')}</dt>
                <dd>
                  {schedule('departure')}
                  <small>{!f.dateHidden && f.departureTimeZone}</small>
                </dd>
              </div>
              <div>
                <dt>{text('计划到达', 'Scheduled arrival')}</dt>
                <dd>
                  {schedule('arrival')}
                  <small>{!f.dateHidden && f.arrivalTimeZone}</small>
                </dd>
              </div>
            </dl>
            {f.state === 'planned' && timeline.scheduled !== null && (
              <dl className="flight-sheet-metrics">
                <div>
                  <dt>{text('计划运行时长', 'Scheduled block time')}</dt>
                  <dd>{minutes(timeline.scheduled)}</dd>
                </div>
              </dl>
            )}
            {timeline.events.some((v) => v !== null) && (
              <section
                className="flight-sheet-operations"
                aria-label={text('实际运行时间轴', 'Actual operations timeline')}
              >
                <h3>{text('实际运行', 'Actual operations')}</h3>
                <ol className="flight-sheet-events">
                  {timeline.events.map(
                    (value, i) =>
                      value !== null && (
                        <li key={eventNames[i]} data-recorded={value !== null}>
                          <span>{eventNames[i]}</span>
                          <time dateTime={value === null ? undefined : new Date(value).toISOString()}>
                            {localOperationTime(value, zones[i]) || missing}
                          </time>
                          {value !== null && zones[i] && <small>{zones[i]}</small>}
                        </li>
                      ),
                  )}
                </ol>
                {timeline.coherent && timeline.total !== null && timeline.total > 0 && (
                  <div className="flight-sheet-duration-bar" aria-hidden="true">
                    {timeline.segments.map((value, i) => (
                      <span key={i} style={{ flexGrow: value || 0 }} title={`${segmentNames[i]} ${minutes(value)}`} />
                    ))}
                  </div>
                )}
                <dl className="flight-sheet-metrics">
                  {timeline.segments.map(
                    (value, i) =>
                      value !== null && (
                        <div key={i}>
                          <dt>{segmentNames[i]}</dt>
                          <dd>{minutes(value)}</dd>
                        </div>
                      ),
                  )}
                  {timeline.total !== null && (
                    <div>
                      <dt>{text('总运行', 'Block time')}</dt>
                      <dd>{minutes(timeline.total)}</dd>
                    </div>
                  )}
                  {timeline.arrivalDeviation !== null && (
                    <div>
                      <dt>{text('到达偏差', 'Arrival deviation')}</dt>
                      <dd className={timeline.arrivalDeviation > 0 ? 'is-delayed' : ''}>
                        {timeline.arrivalDeviation > 0 ? '+' : ''}
                        {Math.round(timeline.arrivalDeviation)} min
                      </dd>
                    </div>
                  )}
                </dl>
              </section>
            )}
            <dl className="flight-sheet-facts">
              {(identity.airline || f.airline) && (
                <div>
                  <dt>{text('航空公司', 'Airline')}</dt>
                  <dd>
                    <button onClick={() => explore({ carrier: carrierCode(f) })}>
                      {t(identity.airline?.name || f.airline || '')} ↗
                    </button>
                  </dd>
                </div>
              )}
              {identity.icao && (
                <div>
                  <dt>{text('呼号 / ICAO', 'Callsign / ICAO')}</dt>
                  <dd>{identity.icao}</dd>
                </div>
              )}
              {f.registration && (
                <div>
                  <dt>{text('注册号', 'Registration')}</dt>
                  <dd>
                    <button onClick={() => explore({ registration: f.registration })}>{f.registration} ↗</button>
                  </dd>
                </div>
              )}
              {f.aircraft && (
                <div>
                  <dt>{text('机型', 'Aircraft')}</dt>
                  <dd>
                    <button
                      onClick={() =>
                        explore(
                          aircraftFamily(f.aircraft)
                            ? { family: aircraftFamily(f.aircraft)?.key }
                            : { model: f.aircraft },
                        )
                      }
                    >
                      {f.aircraft} ↗
                    </button>
                  </dd>
                </div>
              )}
            </dl>
            {!f.dateHidden && f.note && (
              <p className="flight-sheet-note" data-i18n="off">
                {f.note}
              </p>
            )}
          </div>
          <div className="flight-sheet-map">
            <RouteMap flights={[f]} airports={airports} />
          </div>
          <p className="flight-sheet-credit">
            Credit{' '}
            <a href="https://www.norebbo.com/" target="_blank" rel="noreferrer">
              Norebbo
            </a>
          </p>
        </div>
      </div>
    </dialog>
  )
}
