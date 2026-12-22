import { buildEventsIcs, getPublicEvents } from '@/lib/events'
import { isBeta, siteOrigin } from '@/lib/site-env'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const slug = searchParams.get('slug')?.trim()
  const download = searchParams.get('download') === '1'
  const { all } = await getPublicEvents()

  const selected = slug ? all.filter(item => item.slug === slug) : all
  if (slug && !selected.length) {
    return new Response('Event not found.', { status: 404 })
  }

  const ics = buildEventsIcs(selected, siteOrigin())
  const filename = slug ? `${slug.replace(/[^a-z0-9-_]/gi, '') || 'event'}.ics` : 'merak-events.ics'

  return new Response(ics, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      ...(slug || download ? { 'Content-Disposition': `attachment; filename="${filename}"` } : {}),
      'Cache-Control': isBeta ? 'no-store' : 'public, max-age=300, stale-while-revalidate=600',
      ...(isBeta ? { 'X-Robots-Tag': 'noindex, nofollow' } : {}),
    },
  })
}
