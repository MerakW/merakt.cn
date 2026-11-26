import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getPayload } from 'payload'
import config from '@payload-config'
import { isValidBetaVersionToken } from '@/lib/beta-version-auth'
import { isBeta } from '@/lib/site-env'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  if (!isBeta) return new Response(null, { status: 404 })
  const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow, noarchive' }
  const authorizedByToken = isValidBetaVersionToken(
    request.headers.get('x-beta-version-token'),
    process.env.PAYLOAD_SECRET,
  )
  if (!authorizedByToken) {
    const payload = await getPayload({ config })
    const { user } = await payload.auth({ headers: request.headers })
    if (!user) return Response.json({ error: 'Forbidden' }, { status: 403, headers })
  }
  const directory = process.env.MERAK_DATA_DIR || (process.env.DATABASE_URL?.startsWith('file:/')
    ? dirname(fileURLToPath(process.env.DATABASE_URL)) : undefined)
  if (!directory) return Response.json({ environment: 'beta', ready: false }, { status: 503, headers })
  try {
    const snapshot = JSON.parse(await readFile(join(directory, 'beta-snapshot.json'), 'utf8'))
    if (!snapshot.snapshotAt || !snapshot.revision || !Array.isArray(snapshot.migrations)) {
      return Response.json({ environment: 'beta', ready: false }, { status: 503, headers })
    }
    return Response.json({
      environment: 'beta',
      snapshotAt: snapshot.snapshotAt,
      sourceRevision: snapshot.sourceRevision,
      revision: snapshot.revision,
      builtAt: snapshot.builtAt,
      migrations: snapshot.migrations,
    }, { headers })
  } catch {
    return Response.json({ environment: 'beta', ready: false }, { status: 503, headers })
  }
}
