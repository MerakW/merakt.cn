import { cache } from 'react'
import { getPayload } from 'payload'
import config from '@payload-config'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { isFlightPublic } from './public'
import { readThroughCache } from '../server-cache'
import { isBeta } from '../site-env'
import type { FlightRecord, ImportPreview } from './types'

// Both homepage and flight page use the same local-only preview fallback.
// Production always reads published records through the collection access rules.
export const getFlightPageData = cache(async (): Promise<{ flights: FlightRecord[]; preview: boolean }> => {
  return readThroughCache(`site:flights:all:${isBeta ? 'beta' : 'prod'}`, 30_000, async () => {
    const payload = await getPayload({ config })
    const { docs } = await payload.find({ collection: 'flights', limit: 1000, depth: 0, overrideAccess: false, context: { internalFlightDates: true }, sort: '-date' })
    if (docs.length || process.env.NODE_ENV !== 'development') return { flights: docs as unknown as FlightRecord[], preview: false }
    try {
      const data: ImportPreview = JSON.parse(await readFile(resolve('.data/flighty-preview.json'), 'utf8'))
      return { flights: data.flights.map((f, id) => ({ ...f, id, visibility: 'public' as const })), preview: true }
    } catch { return { flights: [], preview: false } }
  })
})

/** Lightweight flight summary for the root layout (terminal metadata and standby screen). */
export const getLayoutFlightSummary = cache(async (): Promise<{ count: number; latest?: FlightRecord }> => {
  return readThroughCache(`site:flights:summary:${isBeta ? 'beta' : 'prod'}`, 30_000, async () => {
    const payload = await getPayload({ config })
    const [countRes, latestRes] = await Promise.all([
      payload.count({ collection: 'flights', overrideAccess: false, where: { state: { equals: 'completed' } } }),
      payload.find({ collection: 'flights', overrideAccess: false, depth: 0, limit: 1, sort: '-date', where: { state: { equals: 'completed' } }, context: { internalFlightDates: true } }),
    ])
    if (countRes.totalDocs === 0 && process.env.NODE_ENV === 'development') {
      const { flights } = await getFlightPageData()
      const completed = flights.filter(f => isFlightPublic(f) && f.state === 'completed').sort((a, b) => b.date.localeCompare(a.date))
      return { count: completed.length, latest: completed[0] }
    }
    return {
      count: countRes.totalDocs,
      latest: latestRes.docs[0] as unknown as FlightRecord | undefined,
    }
  })
})
