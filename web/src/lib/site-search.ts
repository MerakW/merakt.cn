import { isTripPublic } from './blog-post'
import { airportMap } from './flights/airports'
import { getFlightPageData } from './flights/page-data'
import { isFlightPublic, publicFlight } from './flights/public'
import { getGallery } from './gallery-server'
import { manualTranslation, type Locale } from './i18n/core'
import {
  normalizeSearchQuery,
  rankSearchResults,
  type SearchCandidate,
  type SearchResultItem,
  type SearchResultKind,
} from './search-rank'
import { readThroughCache } from './server-cache'
import { isBeta } from './site-env'
import { getPayload } from 'payload'
import config from '@payload-config'
import type { Post, Trip } from '@/payload-types'

export {
  normalizeSearchQuery,
  rankSearchResults,
  type SearchCandidate,
  type SearchResultItem,
  type SearchResultKind,
}

export async function searchSiteContent(query: string, locale: Locale): Promise<SearchResultItem[]> {
  const clean = normalizeSearchQuery(query)
  if (!clean) return []

  const candidates = await readThroughCache(`site:search-index:${locale}:${isBeta ? 'beta' : 'prod'}`, 30_000, async () => {
    const payload = await getPayload({ config })
    const [postsRes, tripsRes, flightData, albums] = await Promise.all([
      payload.find({
        collection: 'posts',
        overrideAccess: false,
        depth: 0,
        sort: '-date',
        pagination: false,
        select: { slug: true, title: true, titleEn: true, excerpt: true, excerptEn: true, category: true, date: true },
      }),
      payload.find({
        collection: 'trips',
        overrideAccess: false,
        depth: 0,
        sort: '-updatedAt',
        pagination: false,
        select: { slug: true, title: true, description: true, visibility: true, publishAt: true, _status: true },
      }),
      getFlightPageData(),
      getGallery(locale),
    ])

    const items: SearchCandidate[] = []
    const now = new Date()

    for (const post of postsRes.docs as Pick<Post, 'id' | 'slug' | 'title' | 'titleEn' | 'excerpt' | 'excerptEn' | 'category' | 'date'>[]) {
      const title = manualTranslation(post.title, post.titleEn, locale)
      const excerpt = manualTranslation(post.excerpt || '', post.excerptEn, locale)
      items.push({
        kind: 'post',
        id: `post:${post.id}`,
        title,
        subtitle: excerpt || undefined,
        meta: [post.date.slice(0, 10), post.category].filter(Boolean).join(' · '),
        href: `/blog/${encodeURIComponent(post.slug)}`,
        keywords: `${post.title} ${post.titleEn || ''} ${post.slug} ${post.category || ''} ${post.excerpt || ''} ${post.excerptEn || ''}`,
      })
    }

    for (const trip of tripsRes.docs as Pick<Trip, 'id' | 'slug' | 'title' | 'description' | 'visibility' | 'publishAt' | '_status'>[]) {
      if (!isTripPublic(trip, now)) continue
      items.push({
        kind: 'trip',
        id: `trip:${trip.id}`,
        title: trip.title,
        subtitle: trip.description || undefined,
        meta: 'TRIP',
        href: `/trips/${encodeURIComponent(trip.slug)}`,
        keywords: `${trip.title} ${trip.slug} ${trip.description || ''}`,
      })
    }

    for (const rawFlight of flightData.flights) {
      if (!isFlightPublic(rawFlight, now)) continue
      const f = publicFlight(rawFlight)
      const fromCity = airportMap.get(f.from)?.city || f.from
      const toCode = f.divertedTo || f.to
      const toCity = airportMap.get(toCode)?.city || toCode
      const flightLabel = f.flightNumber || f.airline || `${f.from}-${toCode}`
      items.push({
        kind: 'flight',
        id: `flight:${f.id}`,
        title: `${flightLabel} · ${f.from} → ${toCode}`,
        subtitle: `${fromCity} → ${toCity}${f.aircraft ? ` · ${f.aircraft}` : ''}`,
        meta: f.date,
        href: `/flights?flight=${encodeURIComponent(String(f.id))}`,
        keywords: `${f.flightNumber || ''} ${f.airline || ''} ${f.from} ${f.to} ${f.divertedTo || ''} ${fromCity} ${toCity} ${f.aircraft || ''} ${f.aircraftCode || ''} ${f.registration || ''} ${f.date}`,
      })
    }

    for (const album of albums) {
      const creditNames = album.photos
        .flatMap(p => (p.photographers || []).map(person => person.name))
        .filter(Boolean)
        .join(' ')
      items.push({
        kind: 'album',
        id: `album:${album.id}`,
        title: album.title || `Fursuit Friday ${album.date}`,
        subtitle: album.description ? album.description.split('\n')[0] : undefined,
        meta: album.date,
        href: `/fursuitfriday?album=${encodeURIComponent(album.slug)}`,
        keywords: `${album.title} ${album.slug} ${album.date} ${album.description} ${creditNames}`,
      })
    }

    return items
  })

  return rankSearchResults(clean, candidates)
}
