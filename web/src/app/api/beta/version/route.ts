import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isBeta } from '@/lib/site-env'

export const dynamic = 'force-dynamic'

export async function GET() {
  if (!isBeta) return new Response(null, { status: 404 })
  const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow, noarchive' }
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
