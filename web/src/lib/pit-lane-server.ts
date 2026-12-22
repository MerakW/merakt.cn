import 'server-only'
import { cache } from 'react'
import type { Payload } from 'payload'
import { fetchAviationWeather } from './aviation-weather'
import { publicPhoto } from './gallery'
import { LOGO_BADGE_PREFIX, buildPitLane, type FriendInput, type PitBox } from './pit-lane'
import { readThroughCache } from './server-cache'
import { isBeta } from './site-env'
import type { Friend } from '@/payload-types'

const cachedPitLane = cache(async (payload: Payload): Promise<PitBox[]> => {
  return readThroughCache(`site:pit-lane:${isBeta ? 'beta' : 'prod'}`, 30_000, async () => {
    try {
      const { docs } = await payload.find({ collection: 'friends', where: { status: { equals: 'approved' } }, depth: 1, limit: 200, pagination: false, overrideAccess: false, sort: 'bay' })
      return buildPitLane((docs as Friend[]).map((friend): FriendInput => {
        const media = friend.logoSource === 'upload' ? friend.avatar : friend.logoSource === 'auto' ? friend.logo : null
        const image = publicPhoto(media ?? null)
        const badge = friend.logoSource === 'auto' && typeof media === 'object' && Boolean(media?.filename?.startsWith(LOGO_BADGE_PREFIX))
        return { ...friend, image: image?.thumbnail || null, imageKind: badge ? 'badge' : 'plate', health: friend.health ?? null }
      }))
    } catch { return [] }
  })
})

/** Public pit lane, safe for anonymous rendering; missing schema (pre-migration) yields an empty lane. */
export async function getPitLane(payload: Payload): Promise<PitBox[]> {
  return cachedPitLane(payload)
}

const FALLBACK_METAR = 'METAR ZSHC ——Z VRB02MPS CAVOK ——/—— Q———— NOSIG'
/** Live ZSHC METAR shared with the aviation-weather cache; decorative, so failure is silent. */
export async function getMetar(): Promise<string> {
  try {
    const weather = await fetchAviationWeather({ station: 'ZSHC', timeoutMs: 2500 })
    const text = weather.metarRaw?.trim().split('\n')[0] || ''
    return /^(METAR |SPECI )?ZSHC \d{6}Z [ -~]{8,160}$/.test(text) ? (text.startsWith('ZSHC') ? `METAR ${text}` : text) : FALLBACK_METAR
  } catch { return FALLBACK_METAR }
}
