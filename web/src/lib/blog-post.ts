import { publicPhoto } from './gallery'
import type { Post, Trip } from '@/payload-types'

/** Check whether an embedded trip relationship is published and currently visible. */
export function isTripPublic(
  trip: Pick<Trip, 'visibility' | 'publishAt' | '_status'>,
  now = new Date(),
): boolean {
  if (trip._status === 'draft') return false
  if (trip.visibility === 'public') return true
  if (trip.visibility === 'scheduled' && trip.publishAt) {
    const at = Date.parse(trip.publishAt)
    return Number.isFinite(at) && at <= now.getTime()
  }
  return false
}

/** Resolve a post's OpenGraph image URL from its public cover, falling back to the site card. */
export function resolvePostOgImage(
  cover: Post['cover'],
  origin: string,
  fallbackUrl: string,
): string {
  if (!cover || typeof cover !== 'object') return fallbackUrl
  const photo = publicPhoto(cover)
  if (!photo || photo.video) return fallbackUrl
  const raw = photo.display || photo.src
  if (!raw) return fallbackUrl
  if (raw.startsWith('/')) return `${origin}${raw}`
  return raw
}
