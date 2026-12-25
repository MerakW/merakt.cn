import { notFound } from 'next/navigation'
import FlightsPage from '../page'
import { translatedMetadata } from '@/lib/i18n/server'

export const dynamic = 'force-dynamic'
type Props = { params: Promise<{ path: string[] }> }

export async function generateMetadata({ params }: Props) {
  const { path } = await params
  return translatedMetadata({
    title: '@i18n:flights.title@',
    alternates: { canonical: '/flights/' + path.map(encodeURIComponent).join('/') },
  })
}

export default async function FlightPath({ params }: Props) {
  const { path } = await params
  if (path.length === 1 && ['atlas', 'logbook', 'collection'].includes(path[0])) return FlightsPage()
  if (path.length === 2 && ['flight', 'airport', 'aircraft', 'airline', 'family'].includes(path[0]))
    return FlightsPage()
  notFound()
}
