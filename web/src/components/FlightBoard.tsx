'use client'
import { lazy, Suspense, useLayoutEffect, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { translate } from '@/lib/i18n/core'
import {
  flightURL,
  parseFlightLocation,
  indexFlights,
  filterFlights,
  airborneProgress,
  type FlightView,
  type FlightLocation,
} from '@/lib/flights/explorer'
import type { Airport } from '@/lib/flights/types'
import type { publicFlight } from '@/lib/flights/public'
import { flightSouvenirs, routeKey } from '@/lib/flights/souvenirs'
import { useLocale } from './Localized'
import ArrowIcon from './ArrowIcon'
import { imageURL } from '@/lib/assets'
import FlightDock from './flight-bento/FlightDock'
import Overview from './flight-bento/Overview'
import FlightAtlas from './flight-bento/AtlasView'
import FeaturedTicket from './FeaturedTicket'
import FlightArchive, { FlightRow } from './FlightArchive'
import FlightCollection from './FlightCollection'
import '@/app/(frontend)/flight-explorer.css'
import './flight-bento/bento.css'
import './flight-bento/records.css'

const FlightCounter = lazy(() => import('./FlightCounter'))
const FlightSouvenirs = lazy(() => import('./FlightSouvenirs'))
const FlightSheet = lazy(() => import('./FlightSheet'))

export type DisplayFlight = ReturnType<typeof publicFlight>
const cityNames: Record<string, string> = {
  HGH: '@i18n:ui.hangzhouXiaoshan2@',
  HKG: '@i18n:ui.hongKong@',
  HND: '@i18n:ui.tokyoHaneda@',
  NRT: '@i18n:ui.tokyoNarita@',
  KIX: '@i18n:ui.osakaKansai@',
  SHA: '@i18n:ui.shanghaiHongqiao@',
  PVG: '@i18n:ui.shanghaiPudong@',
  PEK: '@i18n:ui.beijingCapital@',
  PKX: '@i18n:ui.beijingDaxing@',
  CAN: '@i18n:ui.guangzhouBaiyun@',
  TFU: '@i18n:ui.chengduTianfu@',
  CTU: '@i18n:ui.chengduShuangliu@',
  CKG: '@i18n:ui.chongqingJiangbei@',
  XIY: '@i18n:ui.xianXianyang@',
  SYX: '@i18n:ui.sanyaPhoenix@',
  NGB: '@i18n:ui.ningboLishe@',
  FOC: '@i18n:ui.fuzhouChangle@',
  HAK: '@i18n:ui.haikouMeilan@',
  HRB: '@i18n:ui.harbinTaiping@',
  CGQ: '@i18n:ui.changchunLongjia@',
  BKK: '@i18n:ui.bangkokSuvarnabhumi@',
  SIN: '@i18n:ui.singaporeChangi@',
  AKL: '@i18n:ui.auckland@',
  LHR: '@i18n:ui.londonHeathrow@',
  DOH: '@i18n:ui.dohaHamad@',
  CGK: '@i18n:ui.jakarta@',
  SGN: '@i18n:ui.hoChiMinhCity@',
  DAD: '@i18n:ui.daNang@',
  HKT: '@i18n:ui.phuket@',
  LHW: '@i18n:ui.lanzhouZhongchuan@',
  LYA: '@i18n:ui.luoyangBeijiao@',
  NBS: '@i18n:ui.changbaishan@',
  CGD: '@i18n:ui.changdeTaohuayuan@',
  SJW: '@i18n:ui.shijiazhuangZhengding@',
  WEH: '@i18n:ui.weihai@',
  WUH: '@i18n:ui.wuhanTianhe@',
  YNT: '@i18n:ui.yantaiPenglai@',
}

export default function FlightBoard({
  flights,
  featured,
  airports,
}: {
  flights: DisplayFlight[]
  featured: { kind: 'upcoming' | 'latest'; flight: DisplayFlight } | null
  airports: Airport[]
  preview?: boolean
}) {
  const locale = useLocale()
  const en = locale === 'en'
  const t = (name: string) => translate(name, locale)
  const path = usePathname()
  const search = useSearchParams()
  const { page, data, design } = parseFlightLocation(path, new URLSearchParams(search.toString()))
  const { flight: flightId, ...filters } = data
  const selected = flights.find((f) => flightId && String(f.id) === flightId)
  const airportName = useMemo(() => {
    const cities = new Map(airports.map((a) => [a.iata, a.city]))
    const additional: Record<string, string> = {
      CDG: '巴黎戴高乐',
      FRA: '法兰克福',
      DXB: '迪拜',
      ICN: '首尔仁川',
      JFK: '纽约肯尼迪',
      LAX: '洛杉矶',
      SFO: '旧金山',
      SYD: '悉尼',
    }
    return (code: string) =>
      translate(cityNames[code] || (locale === 'zh-CN' && additional[code]) || cities.get(code) || code, locale)
  }, [airports, locale])
  const index = useMemo(
    () => indexFlights(flights, airports, airportName, (label) => translate(label, locale)),
    [flights, airports, airportName, locale],
  )
  const completed = useMemo(() => filterFlights(index, { state: 'completed' }), [index])
  const year = filters.year
  const years = [...new Set(completed.map((f) => f.date.slice(0, 4)))].sort().reverse()
  const network = useMemo(
    () => (year ? completed.filter((f) => f.date.startsWith(year)) : completed),
    [completed, year],
  )
  const souvenirs = useMemo(() => flightSouvenirs(network, airports), [network, airports])
  const focus = { airport: filters.airport, route: filters.route }
  const matching = filterFlights(index, { year, ...focus, state: 'completed' })
  const hubs = [...new Set(network.flatMap((f) => [f.from, f.divertedTo || f.to]))].sort()
  const routes = [...new Set(network.map(routeKey))].sort()
  const routeCount = new Set(matching.map(routeKey)).size
  const [now, setNow] = useState(0)
  const [highlights, setHighlights] = useState(false)
  const [counted, setCounted] = useState(false)
  useEffect(() => {
    if (!flights.some(f => f.takeoffUTC && !f.touchdownUTC && !f.actualArrivalUTC && f.state !== 'completed')) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 60000)
    return () => clearInterval(timer)
  }, [flights])
  const airborne = flights.find((f) => (!year || f.date.startsWith(year)) && airborneProgress(f, now) !== null)
  const spotlight =
    airborne || (featured && (!year || featured.flight.date.startsWith(year)) ? featured.flight : network[0])
  const memories = useRef<Partial<Record<FlightView, FlightLocation>>>({})
  const href = (view: FlightView, options: FlightLocation = {}) => flightURL(view, options, design)
  function visit(view: FlightView, options: FlightLocation = {}, replace = false, scroll = true) {
    const url = href(view, options)
    if (url === location.pathname + location.search) return
    memories.current[page] = filters
    if (replace) history.replaceState(null, '', url)
    else history.pushState(options.flight ? { flightOverlay: true } : null, '', url)
    if (scroll) window.scrollTo({ top: 0, behavior: 'instant' })
  }
  const searchInput = useRef<HTMLInputElement>(null)
  const searchPending = useRef(false)
  function focusSearch() {
    window.scrollTo({ top: 0, behavior: 'instant' })
    searchInput.current?.focus({ preventScroll: true })
  }
  function searchFlights() {
    if (page === 'logbook') return focusSearch()
    searchPending.current = true
    visit('logbook', { year })
  }
  useLayoutEffect(() => {
    if (page === 'logbook' && searchPending.current) {
      searchPending.current = false
      focusSearch()
    }
  }, [page])
  function switchView(view: FlightView) {
    if (view === page) return
    const saved = memories.current[view]
    const options = saved && saved.year === year ? saved : { year }
    if (
      (page === 'atlas' && (view === 'overview' || view === 'logbook')) ||
      (page === 'logbook' && view === 'overview')
    ) {
      visit(view, { ...options, year, ...focus })
    } else visit(view, options)
  }
  const open = (f: DisplayFlight) => visit(page, { ...filters, flight: String(f.id) }, false, false)
  const close = () => (history.state?.flightOverlay ? history.back() : visit(page, filters, true, false))
  function explore(choice: FlightLocation) {
    const options = { ...choice, year }
    if (
      selected &&
      selected.state !== 'completed' &&
      !filterFlights(index, { ...options, state: 'completed' }).length
    ) {
      visit('logbook', options)
      return
    }
    if (!options.tab)
      options.tab = options.registration
        ? 'airframes'
        : options.airport
          ? 'airports'
          : options.carrier
            ? 'airlines'
            : 'aircraft'
    visit('collection', options)
  }
  const atlas = page === 'atlas'
  const overview = page === 'overview'
  function changeYear(value?: string) {
    if (page === 'collection') return visit(page, { year: value, tab: filters.tab }, false, false)
    const records = value ? completed.filter((f) => f.date.startsWith(value)) : completed
    const airport = records.some((f) => f.from === filters.airport || (f.divertedTo || f.to) === filters.airport)
      ? filters.airport
      : undefined
    const route = records.some((f) => routeKey(f) === filters.route) ? filters.route : undefined
    visit(page, { year: value, airport, route }, false, false)
  }
  const showInLog = (choice: Pick<FlightLocation, 'airport' | 'route'>) =>
    visit('logbook', { year, ...choice, state: 'completed' })
  return (
    <div className="flight-page flight-bento">
      <header className="topbar">
        <h1>
          <button className="signature" onClick={() => visit('overview', { year })}>
            <img src={imageURL('/identity/merak-avatar.webp')} alt="" width={44} height={44} />
            Between Cities.
          </button>
        </h1>
        <div className="tools">
          {(overview || page === 'collection') && !!years.length && (
            <select
              aria-label={t('ui.year')}
              value={year || ''}
              onChange={(e) => changeYear(e.target.value || undefined)}
            >
              <option value="">{t('ui.allYears')}</option>
              {years.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
          )}
        </div>
      </header>
      <FlightDock onSearch={searchFlights} value={page} onChange={switchView} />
      {flightId && !selected && (
        <p role="status" className="flight-unavailable">
          {en ? 'Flight unavailable' : '该航段暂不可用'}{' '}
          <button className="flight-action" onClick={close}>
            {en ? 'Dismiss' : '关闭'}
          </button>
        </p>
      )}
      {overview && (
        <Overview
          flights={network}
          matching={matching}
          stats={souvenirs}
          airports={airports}
          airportName={airportName}
          focus={focus}
          onSelect={(choice) => visit('overview', { year, ...choice }, false, false)}
          open={open}
          showInLog={showInLog}
          explore={explore}
          onAtlas={() => visit('atlas', { year, ...focus })}
        >
          {spotlight ? (
            <FeaturedTicket
              flight={spotlight}
              airportName={airportName}
              progress={airborne ? airborneProgress(airborne, now) : null}
              onOpen={open}
            />
          ) : (
            <section className="tile jet empty-board">
              <h2>
                {flights.length
                  ? en
                    ? 'No upcoming or completed flights'
                    : '暂无计划或已完成航段'
                  : t('ui.noPublicFlightsYet')}
              </h2>
            </section>
          )}
        </Overview>
      )}
      {!overview && (
        <div className={atlas ? 'tile subview' : 'record-views'}>
          {atlas && (
            <>
              <div className="atlas-toolbar">
                <div className="atlas-years" role="group" aria-label={t('ui.year')}>
                  {[undefined, ...years].map((y) => (
                    <button key={y || 'all'} aria-pressed={year === y} onClick={() => changeYear(y)}>
                      {y || t('ui.allYears')}
                    </button>
                  ))}
                </div>
                <select
                  className="flight-select"
                  aria-label={en ? 'Airport' : '机场'}
                  value={filters.airport || ''}
                  onChange={(e) => visit('atlas', { year, airport: e.target.value }, false, false)}
                >
                  <option value="">{en ? 'All airports' : '全部机场'}</option>
                  {hubs.map((code) => (
                    <option key={code} value={code}>
                      {code} · {airportName(code)}
                    </option>
                  ))}
                </select>
                <select
                  className="flight-select"
                  aria-label={en ? 'Route' : '往返航线'}
                  value={filters.route || ''}
                  onChange={(e) => visit('atlas', { year, route: e.target.value }, false, false)}
                >
                  <option value="">{en ? 'All routes' : '全部航线'}</option>
                  {routes.map((key) => (
                    <option key={key} value={key}>
                      {key.replace('–', ' ↔ ')}
                    </option>
                  ))}
                </select>
              </div>
              <section className="network-layout network-full">
                <div>
                  <FlightAtlas
                    flights={network}
                    airports={airports}
                    airportName={airportName}
                    airport={filters.airport}
                    route={filters.route}
                    onSelect={(choice) => visit('atlas', { year, ...choice }, false, false)}
                  />
                  <div className="network-stats">
                    <span>
                      {routeCount} {en ? (routeCount === 1 ? 'route' : 'routes') : '条航线'} · {matching.length}{' '}
                      {en ? (matching.length === 1 ? 'flight' : 'flights') : '个航段'}
                    </span>
                    {filters.airport && (
                      <button className="flight-action" onClick={() => explore({ airport: filters.airport })}>
                        {airportName(filters.airport)} <ArrowIcon direction="up-right" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="network-recent">
                  <button className="network-link" onClick={() => showInLog(focus)}>
                    {(focus.airport || focus.route)?.replace('–', ' ↔ ') || (en ? 'Logbook' : '飞行档案')}
                    <ArrowIcon direction="up-right" />
                  </button>
                  <div className="network-rows" key={[year, focus.airport, focus.route].join(':')}>
                    {matching.map((f) => (
                      <FlightRow compact key={f.id} flight={f} airportName={airportName} onOpen={open} />
                    ))}
                    {!matching.length && (
                      <p className="empty-list">{t('ui.noMatchingFlightsTryADifferentYearOr')}</p>
                    )}
                  </div>
                </div>
              </section>
            </>
          )}
          {page === 'logbook' && (
            <FlightArchive
              searchInput={searchInput}
              flights={flights}
              results={filterFlights(index, filters)}
              airportName={airportName}
              filters={filters}
              onChange={(next, replace) => visit('logbook', next, replace, false)}
              onOpen={open}
            />
          )}
          {page === 'collection' && (
            <FlightCollection
              flights={network}
              airports={airports}
              airportName={airportName}
              selection={filters}
              onSelect={explore}
              onRoute={(route) => visit('atlas', { year, route })}
              onOpen={open}
              onLogbook={({ airport, registration, family, carrier, model, alliance }) =>
                visit('logbook', {
                  year,
                  airport,
                  registration,
                  family,
                  carrier,
                  model,
                  alliance,
                  state: 'completed',
                })
              }
            />
          )}
        </div>
      )}
      {overview && network.length > 0 && (
        <details className="flight-highlights" onToggle={event => setHighlights(event.currentTarget.open)}>
          <summary id="souvenir-heading">{t('ui.flightHighlights')}</summary>
          {highlights && (
            <Suspense fallback={null}>
              <FlightCounter
                counted={counted}
                onCount={() => setCounted(true)}
                km={souvenirs.totalKm}
                flights={souvenirs.count}
                airports={souvenirs.airports.length}
                airlines={souvenirs.airlineCount}
              />
              <FlightSouvenirs
                souvenirs={souvenirs}
                airportName={airportName}
                open={open}
                filterRoute={(route) => visit('atlas', { year, route })}
                explore={explore}
              />
            </Suspense>
          )}
        </details>
      )}
      <footer>
        <a className="quiet-link" href="/trips">
          {t('trips.title')} <ArrowIcon />
        </a>
        <p className="flight-page-credit">
          {t('ui.aircraftIllustrationCredit')}{' '}
          <a href="https://www.norebbo.com/" target="_blank" rel="noreferrer">
            Norebbo
          </a>
        </p>
      </footer>
      {selected && (
        <Suspense fallback={null}>
          <FlightSheet
            key={selected.id}
            flight={selected}
            airports={airports}
            airportName={airportName}
            onClose={close}
            onExplore={explore}
          />
        </Suspense>
      )}
    </div>
  )
}
