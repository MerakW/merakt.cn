import { readThroughCache } from './server-cache'
import { isBeta } from './site-env'
import { buildEventsIcs, type PublicEventItem } from './events-ics'
import { getPayload } from 'payload'
import config from '@payload-config'
import type { Event } from '@/payload-types'

export { buildEventsIcs, type PublicEventItem }

export async function getPublicEvents(): Promise<{
  all: PublicEventItem[]
  upcoming: PublicEventItem[]
  past: PublicEventItem[]
}> {
  const docs = await readThroughCache(`site:events:${isBeta ? 'beta' : 'prod'}`, 30_000, async () => {
    const payload = await getPayload({ config })
    const res = await payload.find({
      collection: 'events',
      overrideAccess: false,
      depth: 0,
      sort: 'start',
      pagination: false,
    })
    return (res.docs as Event[]).map(doc => ({
      id: doc.id,
      title: doc.title,
      slug: doc.slug,
      start: doc.start,
      end: doc.end,
      timeZone: doc.timeZone || 'Asia/Shanghai',
      location: doc.location,
      description: doc.description,
      cancelled: Boolean(doc.cancelled),
      url: doc.url,
    }))
  })

  const nowMs = Date.now()
  const upcoming: PublicEventItem[] = []
  const past: PublicEventItem[] = []
  for (const item of docs) {
    const endMs = Date.parse(item.end)
    if (Number.isFinite(endMs) && endMs < nowMs) past.push(item)
    else upcoming.push(item)
  }
  past.reverse()
  return { all: docs, upcoming, past }
}
