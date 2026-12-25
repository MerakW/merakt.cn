'use client'

import { useEffect, useState, type Ref } from 'react'
import Localized, { useLocale, useTranslator } from './Localized'
import Chevron from './flight-bento/Chevron'
import AircraftPortrait from './AircraftPortrait'
import ArchiveTabs from './ArchiveTabs'
import ArrowIcon from './ArrowIcon'
import AutoLoadMore from './AutoLoadMore'
import FlightNumber from './FlightNumber'
import type { DisplayFlight } from './FlightBoard'
import { landingAirport, routeKey } from '@/lib/flights/souvenirs'
import { flightIdentity } from '@/lib/flights/airlines'
import { aircraftFamily, carrierCode } from '@/lib/flights/collection'
import { type FlightFilters } from '@/lib/flights/explorer'
import { arrivalDelayMinutes } from '@/lib/flights/display-time'

const labels = {
  completed: 'flightStatus.completed',
  planned: 'flightStatus.planned',
  cancelled: 'flightStatus.cancelled',
  unconfirmed: 'flightStatus.unconfirmed',
}
type RowProps = {
  flight: DisplayFlight
  onOpen: (flight: DisplayFlight) => void
  airportName: (code: string) => string
}

function FlightState({ f }: { f: DisplayFlight }) {
  const delay = f.divertedTo ? 0 : arrivalDelayMinutes(f)
  return (
    <Localized>
      <span className={'log-status ' + f.state}>
        {f.divertedTo ? 'ui.diverted' : labels[f.state]}
        {delay > 0 && <small> +{delay} min</small>}
      </span>
    </Localized>
  )
}

export function FlightRow({ flight: f, onOpen, airportName, compact = false }: RowProps & { compact?: boolean }) {
  const to = landingAirport(f)
  return (
    <button
      type="button"
      className={'log-row' + (compact ? ' log-row-short' : '')}
      aria-haspopup="dialog"
      onClick={() => onOpen(f)}
    >
      <span className="log-date">{(compact ? f.date : f.date.slice(5)).replaceAll('-', '.')}</span>
      <FlightNumber flight={f} />
      <span className="log-pair">
        <span>
          {f.from}
          {!compact && <small>{airportName(f.from)}</small>}
        </span>
        <ArrowIcon />
        <span>
          {to}
          {!compact && <small>{airportName(to)}</small>}
        </span>
      </span>
      {!compact && (
        <>
          <span className="log-thumbnail">
            <AircraftPortrait flight={f} />
          </span>
          <span className="log-model">
            {f.aircraft || f.aircraftCode}
            <small>{f.registration}</small>
          </span>
          <FlightState f={f} />
        </>
      )}
      {compact ? <ArrowIcon direction="up-right" /> : <Chevron />}
    </button>
  )
}

function Ticket({ flight: f, onOpen, airportName }: RowProps) {
  return (
    <button className="flight-pass" aria-haspopup="dialog" onClick={() => onOpen(f)}>
      <span className="pass-meta">
        <span>{f.date.replaceAll('-', '.')}</span>
        <FlightState f={f} />
      </span>
      <span className="pass-airports">
        <span>
          <strong>{f.from}</strong>
          <small>{airportName(f.from)}</small>
        </span>
        <ArrowIcon />
        <span>
          <strong>{landingAirport(f)}</strong>
          <small>{airportName(landingAirport(f))}</small>
        </span>
      </span>
      <AircraftPortrait flight={f} />
      <span className="pass-foot">
        <FlightNumber flight={f} />
        <span>{f.aircraft || f.aircraftCode}</span>
        <Chevron />
      </span>
    </button>
  )
}

const unique = (items: (string | undefined)[]) => [...new Set(items.filter((v): v is string => !!v))].sort()
type Props = Omit<RowProps, 'flight'> & {
  flights: DisplayFlight[]
  searchInput: Ref<HTMLInputElement>
  results: DisplayFlight[]
  filters: FlightFilters
  onChange: (next: FlightFilters, replace?: boolean) => void
}

export default function FlightArchive({
  searchInput,
  flights,
  results,
  filters,
  onChange,
  airportName,
  onOpen,
}: Props) {
  const en = useLocale() === 'en'
  const t = useTranslator()
  const [query, setQuery] = useState(filters.q || '')
  useEffect(() => setQuery(filters.q || ''), [filters.q])
  const [limit, setLimit] = useState(36)
  const tags = filters.view === 'tags'
  const airports = unique(flights.flatMap((f) => [f.from, landingAirport(f)]))
  const carriers = new Map(flights.map((f) => [carrierCode(f), flightIdentity(f).airline?.name || f.airline]))
  const airportLabel = (code: string) => code + ' · ' + airportName(code)
  const controls: { key: keyof FlightFilters; title: string; values: string[]; label?: (v: string) => string }[] =
    [
      { key: 'year', title: t('ui.allYears'), values: unique(flights.map((f) => f.date.slice(0, 4))).reverse() },
      {
        key: 'state',
        title: en ? 'All statuses' : '全部状态',
        values: ['completed', 'planned', 'unconfirmed', 'cancelled', 'history'],
        label: (v) => t(v === 'history' ? 'ui.pastFlights' : labels[v as keyof typeof labels]),
      },
      { key: 'airport', title: en ? 'Airport' : '机场', values: airports, label: airportLabel },
      {
        key: 'carrier',
        title: en ? 'Airline' : '航司',
        values: unique([...carriers.keys()]),
        label: (v) => t(carriers.get(v) || v),
      },
      {
        key: 'from',
        title: en ? 'From' : '出发机场',
        values: unique(flights.map((f) => f.from)),
        label: airportLabel,
      },
      {
        key: 'to',
        title: en ? 'To' : '抵达机场',
        values: unique(flights.map(landingAirport)),
        label: airportLabel,
      },
      {
        key: 'route',
        title: en ? 'Route' : '往返航线',
        values: unique(flights.map(routeKey)),
        label: (v) => v.replace('–', ' ↔ '),
      },
      {
        key: 'family',
        title: en ? 'Family' : '机型家族',
        values: unique(flights.map((f) => aircraftFamily(f.aircraft)?.key)),
      },
      { key: 'model', title: en ? 'Aircraft' : '具体机型', values: unique(flights.map((f) => f.aircraft)) },
      {
        key: 'registration',
        title: en ? 'Registration' : '注册号',
        values: unique(flights.map((f) => f.registration)),
      },
    ]
  if (filters.alliance)
    controls.push({
      key: 'alliance',
      title: en ? 'Alliance' : '联盟',
      values: ['skyteam', 'star', 'oneworld', 'others'],
      label: (v) => t('ui.' + (v === 'star' ? 'starAlliance' : v === 'others' ? 'otherAirlines' : v)),
    })
  const [more, setMore] = useState(false)
  const groups = new Map<string, DisplayFlight[]>()
  for (const f of results.slice(0, limit)) {
    const month = f.date.slice(0, f.dateHidden ? 4 : 7)
    if (!groups.has(month)) groups.set(month, [])
    groups.get(month)!.push(f)
  }
  const hasFilters = filters.q || controls.some((c) => filters[c.key])
  return (
    <section className={'flight-logbook ' + (tags ? 'pass-list' : 'log-list')}>
      <div className="record-toolbar">
        <div className="log-tools">
          <label className="log-search">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <circle cx="10" cy="10" r="7" />
              <path d="m15 15 6 6" />
            </svg>
            <input
              ref={searchInput}
              type="search"
              value={query}
              aria-label={en ? 'Search flights' : '搜索航班'}
              placeholder={en ? 'Airport, flight, aircraft or registration' : '搜索机场、航班号、机型或注册号'}
              onChange={(e) => {
                setQuery(e.target.value)
                onChange({ ...filters, q: e.target.value }, true)
              }}
            />
          </label>
          <ArchiveTabs
            className="record-switch"
            label={t('ui.archiveDisplay')}
            value={tags ? 'tags' : 'list'}
            options={[
              { value: 'list', label: <span data-i18n="off">{en ? 'List' : '列表'}</span> },
              { value: 'tags', label: en ? 'Tickets' : '票根' },
            ]}
            onChange={(v) => onChange({ ...filters, view: v === 'tags' ? 'tags' : undefined })}
          />
        </div>
        <div className="log-controls">
          {controls.map(
            ({ key, title, values, label }, i) =>
              (i < 4 || more || filters[key]) && (
                <select
                  className="flight-select"
                  key={key}
                  data-set={!!filters[key]}
                  aria-label={title}
                  value={filters[key] || ''}
                  onChange={(e) => onChange({ ...filters, [key]: e.target.value || undefined })}
                >
                  <option value="">{title}</option>
                  {values.map((v) => (
                    <option key={v} value={v}>
                      {label?.(v) || v}
                    </option>
                  ))}
                </select>
              ),
          )}
          <button className="flight-action" aria-expanded={more} onClick={() => setMore(!more)}>
            {more ? (en ? 'Less' : '收起') : en ? 'More filters' : '更多筛选'} {more ? '−' : '+'}
          </button>
          {hasFilters && (
            <button className="flight-action" onClick={() => onChange({ view: filters.view })}>
              {t('ui.clearFilters')}
            </button>
          )}
          <span role="status">
            {results.length} {en ? (results.length === 1 ? 'flight' : 'flights') : '条记录'}
          </span>
        </div>
      </div>
      {!results.length && <p className="empty-list">{t('ui.noMatchingFlightsTryADifferentYearOr')}</p>}
      {[...groups].map(([month, entries]) => (
        <section key={month} className="log-group">
          <h2>
            {month.length === 4
              ? month
              : new Intl.DateTimeFormat(en ? 'en-US' : 'zh-CN', {
                  year: 'numeric',
                  month: 'short',
                  timeZone: 'UTC',
                }).format(new Date(month + '-01T00:00:00Z'))}
          </h2>
          <ol className={tags ? 'pass-grid' : 'log-rows'}>
            {entries.map((f) => (
              <li key={f.id}>
                {tags ? (
                  <Ticket flight={f} airportName={airportName} onOpen={onOpen} />
                ) : (
                  <FlightRow flight={f} airportName={airportName} onOpen={onOpen} />
                )}
              </li>
            ))}
          </ol>
        </section>
      ))}
      {results.length > limit && (
        <AutoLoadMore visible={limit} total={results.length} onLoad={() => setLimit((v) => v + 36)} />
      )}
    </section>
  )
}
