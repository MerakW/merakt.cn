import {
  clearManualLocation,
  getManualLocation,
  normalizeManualLocation,
  saveManualLocation,
} from '@/lib/profile-location'
import config from '@payload-config'
import { headers } from 'next/headers'
import { getPayload } from 'payload'

export const dynamic = 'force-dynamic'

async function canEditLocation(): Promise<boolean> {
  try {
    const payload = await getPayload({ config })
    const requestHeaders = await headers()
    const { user } = await payload.auth({ headers: requestHeaders })
    return Boolean(user)
  } catch {
    return false
  }
}

export async function GET() {
  const manual = await getManualLocation()
  return Response.json(manual ?? { mode: 'auto' }, {
    headers: { 'Cache-Control': 'no-store' },
  })
}

export async function POST(request: Request) {
  if (!(await canEditLocation())) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  if (body && typeof body === 'object' && (body as { mode?: unknown }).mode === 'auto') {
    await clearManualLocation()
    return Response.json({ mode: 'auto' })
  }

  const normalized = normalizeManualLocation(body)
  if (!normalized) {
    return Response.json(
      { error: 'Please provide a valid city and coordinates (or a known IATA airport code).' },
      { status: 400 },
    )
  }

  await saveManualLocation(normalized)
  return Response.json(normalized)
}
