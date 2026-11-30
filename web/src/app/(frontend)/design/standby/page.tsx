import { notFound } from 'next/navigation'
import { getPayload } from 'payload'
import config from '@payload-config'
import Localized from '@/components/Localized'
import PaddockStandby from '@/components/PaddockStandby'
import { getLocale, translatedMetadata } from '@/lib/i18n/server'
import { translatedNote } from '@/lib/i18n/content'
import { getFlightPageData } from '@/lib/flights/page-data'
import { isFlightPublic } from '@/lib/flights/public'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  return translatedMetadata({
    title: '@i18n:standby.previewTitle@',
    robots: { index: false, follow: false },
  })
}

export default async function StandbyDesignPreviewPage() {
  if (process.env.NODE_ENV !== 'development') notFound()

  const locale = await getLocale()
  const payload = await getPayload({ config })
  const [notes, flightData] = await Promise.all([
    payload.find({ collection: 'notes', limit: 1, sort: '-date', depth: 0, overrideAccess: false }),
    getFlightPageData(),
  ])

  const latestFlight = flightData.flights
    .filter((f) => isFlightPublic(f) && f.state === 'completed')
    .sort((a, b) => b.date.localeCompare(a.date))[0]
  const latestNote = translatedNote(notes.docs[0], locale)

  const standbyFlight = latestFlight
    ? {
        number: latestFlight.flightNumber || '',
        from: latestFlight.from,
        to: latestFlight.to,
        date: latestFlight.date,
        aircraft: latestFlight.aircraftCode || latestFlight.aircraft || undefined,
      }
    : {
        number: 'CA 1711',
        from: 'HGH',
        to: 'PEK',
        date: '2026-11-28',
        aircraft: 'A359',
      }

  const standbyNote = latestNote
    ? { text: latestNote.text, date: latestNote.date }
    : {
        text: 'Copy, head down. Standing by in the paddock.',
        date: '2026-11-30',
      }

  return (
    <Localized>
      <PaddockStandby
        previewMode
        latestFlight={standbyFlight}
        latestNote={standbyNote}
      />
    </Localized>
  )
}
