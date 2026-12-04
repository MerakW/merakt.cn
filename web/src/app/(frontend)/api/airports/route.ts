import { findAirportByCode, searchAirports } from '@/lib/flights/airport-search'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const rawCode = searchParams.get('code')

  if (rawCode !== null) {
    const airport = findAirportByCode(rawCode)
    if (!airport) {
      return Response.json(
        { error: 'Airport not found.' },
        { status: 404, headers: { 'Cache-Control': 'no-store' } },
      )
    }
    return Response.json(
      { airport },
      { status: 200, headers: { 'Cache-Control': 'public, max-age=86400' } },
    )
  }

  const query = (searchParams.get('q') || '').slice(0, 40)
  return Response.json(
    { airports: searchAirports(query, 25) },
    { status: 200, headers: { 'Cache-Control': 'public, max-age=86400' } },
  )
}
