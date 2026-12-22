import type { MetadataRoute } from 'next'
import { getPayload } from 'payload'
import config from '@payload-config'
import { isTripPublic } from '@/lib/blog-post'
import { isBeta, siteOrigin } from '@/lib/site-env'

export const dynamic = 'force-dynamic'

const STATIC_PATHS = ['/', '/flights', '/trips', '/fursuitfriday', '/blog', '/visitors', '/pit-lane', '/merak', '/card']

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (isBeta) return []
  const origin = siteOrigin()
  const entries: MetadataRoute.Sitemap = STATIC_PATHS.map(path => ({
    url: `${origin}${path}`,
  }))
  try {
    const payload = await getPayload({ config })
    const [{ docs }, { docs: trips }] = await Promise.all([
      payload.find({
        collection: 'posts',
        overrideAccess: false,
        depth: 0,
        pagination: false,
        select: { slug: true, updatedAt: true, date: true },
      }),
      payload.find({
        collection: 'trips',
        overrideAccess: false,
        depth: 0,
        pagination: false,
        select: { slug: true, updatedAt: true, visibility: true, publishAt: true, _status: true },
      }),
    ])
    for (const post of docs) {
      if (!post.slug) continue
      const lastModified = post.updatedAt || post.date || undefined
      entries.push({
        url: `${origin}/blog/${encodeURIComponent(post.slug)}`,
        ...(lastModified ? { lastModified } : {}),
      })
    }
    for (const trip of trips) {
      if (!trip.slug || !isTripPublic(trip)) continue
      entries.push({
        url: `${origin}/trips/${encodeURIComponent(trip.slug)}`,
        ...(trip.updatedAt ? { lastModified: trip.updatedAt } : {}),
      })
    }
  } catch {
    // Keep static entries available if the database is temporarily unavailable.
  }
  return entries
}
