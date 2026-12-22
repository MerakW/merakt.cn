import { isTripPublic } from './blog-post'
import { airportMap } from './flights/airports'
import { getFlightPageData } from './flights/page-data'
import { isFlightPublic, publicFlight } from './flights/public'
import { endpointDistance, landingAirport } from './flights/souvenirs'
import type { Airport } from './flights/types'
import { publicAlbum, publicPhoto, type GalleryAlbum, type GalleryPhoto } from './gallery'
import { manualTranslation, type Locale } from './i18n/core'
import { readThroughCache } from './server-cache'
import { isBeta } from './site-env'
import { getPayload } from 'payload'
import config from '@payload-config'
import type { Album, Post, Trip } from '@/payload-types'

export type TripSummary = {
  id: number
  slug: string
  title: string
  description?: string | null
  cover: GalleryPhoto | null
  flightCount: number
  albumCount: number
  postCount: number
  dateRange?: string
  routeSummary?: string
  totalKm: number
}

export type TripPostCard = {
  id: number
  slug: string
  title: string
  excerpt?: string | null
  date: string
}

export type TripDetail = {
  trip: {
    id: number
    slug: string
    title: string
    description?: string | null
    cover: GalleryPhoto | null
    dateRange?: string
    routeSummary?: string
    totalKm: number
  }
  flights: ReturnType<typeof publicFlight>[]
  airports: Airport[]
  albums: GalleryAlbum[]
  posts: TripPostCard[]
}

function relationId(value: unknown): number | null {
  if (typeof value === 'number') return value
  if (value && typeof value === 'object' && 'id' in value && typeof value.id === 'number') {
    return value.id
  }
  return null
}

function relationIds(values: unknown): number[] {
  if (!Array.isArray(values)) return []
  return values.map(relationId).filter((id): id is number => id !== null)
}

function summarizeDates(dates: string[]): string | undefined {
  const clean = dates
    .map(d => d.slice(0, 10))
    .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort()
  if (!clean.length) return undefined
  const first = clean[0].replaceAll('-', '.')
  const last = clean.at(-1)!.replaceAll('-', '.')
  return first === last ? first : `${first} – ${last}`
}

function computeFlightTelemetry(flights: ReturnType<typeof publicFlight>[]) {
  const ordered = [...flights].sort((a, b) => a.date.localeCompare(b.date))
  let totalKm = 0
  for (const f of ordered) {
    if (f.state === 'cancelled') continue
    const km = endpointDistance(airportMap.get(f.from), airportMap.get(landingAirport(f)))
    if (km !== null) totalKm += km
  }
  let routeSummary: string | undefined
  if (ordered.length === 2 && ordered[0].from === landingAirport(ordered[1]) && landingAirport(ordered[0]) === ordered[1].from) {
    routeSummary = `${ordered[0].from} ⇄ ${landingAirport(ordered[0])}`
  } else if (ordered.length > 0) {
    const chain: string[] = []
    for (const f of ordered) {
      const to = landingAirport(f)
      if (chain.at(-1) !== f.from) chain.push(f.from)
      if (chain.at(-1) !== to) chain.push(to)
    }
    if (chain.length) routeSummary = chain.join(' → ')
  }
  return { routeSummary, totalKm: Math.round(totalKm) }
}

async function loadTripWorld(locale: Locale) {
  return readThroughCache(`site:trips-world:${locale}:${isBeta ? 'beta' : 'prod'}`, 30_000, async () => {
    const payload = await getPayload({ config })
    const [tripsRes, flightData, albumsRes, postsRes] = await Promise.all([
      payload.find({ collection: 'trips', overrideAccess: false, depth: 1, sort: '-updatedAt', pagination: false }),
      getFlightPageData(),
      payload.find({ collection: 'albums', overrideAccess: false, depth: 1, sort: '-date', pagination: false }),
      payload.find({
        collection: 'posts',
        overrideAccess: false,
        depth: 0,
        sort: '-date',
        pagination: false,
        select: { slug: true, title: true, titleEn: true, excerpt: true, excerptEn: true, date: true, relatedTrips: true },
      }),
    ])

    const now = new Date()
    const visibleTrips = (tripsRes.docs as Trip[]).filter(trip => isTripPublic(trip, now))
    const visibleFlights = flightData.flights.filter(flight => isFlightPublic(flight, now))
    const visibleAlbums = (albumsRes.docs as Album[])
      .map(album => ({
        tripId: relationId(album.trip),
        album: publicAlbum(album, locale),
      }))
      .filter((item): item is { tripId: number | null; album: GalleryAlbum } => Boolean(item.album))
    const visiblePosts = (postsRes.docs as Pick<Post, 'id' | 'slug' | 'title' | 'titleEn' | 'excerpt' | 'excerptEn' | 'date' | 'relatedTrips'>[])

    return { visibleTrips, visibleFlights, visibleAlbums, visiblePosts }
  })
}

export async function getPublicTrips(locale: Locale): Promise<TripSummary[]> {
  const { visibleTrips, visibleFlights, visibleAlbums, visiblePosts } = await loadTripWorld(locale)

  return visibleTrips.map(trip => {
    const tripFlights = visibleFlights.filter(f => relationId(f.trip) === trip.id).map(publicFlight)
    const tripAlbums = visibleAlbums.filter(item => item.tripId === trip.id).map(item => item.album)
    const tripPosts = visiblePosts.filter(post => relationIds(post.relatedTrips).includes(trip.id))
    const dates = [
      ...tripFlights.filter(f => !f.dateHidden).map(f => f.date),
      ...tripAlbums.map(a => a.date),
      ...tripPosts.map(p => p.date),
    ]
    const telemetry = computeFlightTelemetry(tripFlights)
    return {
      id: trip.id,
      slug: trip.slug,
      title: trip.title,
      description: trip.description,
      cover: publicPhoto(trip.cover),
      flightCount: tripFlights.length,
      albumCount: tripAlbums.length,
      postCount: tripPosts.length,
      dateRange: summarizeDates(dates),
      routeSummary: telemetry.routeSummary,
      totalKm: telemetry.totalKm,
    }
  })
}

export async function getPublicTripDetail(slug: string, locale: Locale): Promise<TripDetail | null> {
  const { visibleTrips, visibleFlights, visibleAlbums, visiblePosts } = await loadTripWorld(locale)
  const trip = visibleTrips.find(item => item.slug === slug)
  if (!trip) return null

  const flights = visibleFlights
    .filter(f => relationId(f.trip) === trip.id)
    .map(publicFlight)
    .sort((a, b) => a.date.localeCompare(b.date))

  const usedCodes = new Set(flights.flatMap(f => [f.from, f.to, f.divertedTo].filter(Boolean) as string[]))
  const airports = [...usedCodes].flatMap(code => (airportMap.has(code) ? [airportMap.get(code)!] : []))

  const albums = visibleAlbums
    .filter(item => item.tripId === trip.id)
    .map(item => item.album)

  const posts: TripPostCard[] = visiblePosts
    .filter(post => relationIds(post.relatedTrips).includes(trip.id))
    .map(post => ({
      id: post.id,
      slug: post.slug,
      title: manualTranslation(post.title, post.titleEn, locale),
      excerpt: manualTranslation(post.excerpt, post.excerptEn, locale),
      date: post.date,
    }))

  const telemetry = computeFlightTelemetry(flights)
  const dateRange = summarizeDates([
    ...flights.filter(f => !f.dateHidden).map(f => f.date),
    ...albums.map(a => a.date),
    ...posts.map(p => p.date),
  ])

  return {
    trip: {
      id: trip.id,
      slug: trip.slug,
      title: trip.title,
      description: trip.description,
      cover: publicPhoto(trip.cover),
      dateRange,
      routeSummary: telemetry.routeSummary,
      totalKm: telemetry.totalKm,
    },
    flights,
    airports,
    albums,
    posts,
  }
}
