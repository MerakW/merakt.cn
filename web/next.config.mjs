import { withPayload } from '@payloadcms/next/withPayload'
import { execFileSync } from 'node:child_process'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const buildLabel = process.env.BUILD_ID || new Date().toISOString().replace(/[-:]/g, '').replace('T', '.').slice(0, 15)
const suppliedCommit = process.env.GIT_SHA || process.env.GITHUB_SHA || process.env.VERCEL_GIT_COMMIT_SHA
let commit = /^[a-f0-9]{7,40}$/i.test(suppliedCommit || '') ? suppliedCommit : ''
if (!commit) {
  try { commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dirname(fileURLToPath(import.meta.url)), encoding: 'utf8', stdio: ['ignore','pipe','ignore'] }).trim() } catch { /* Exported builds can supply GIT_SHA. */ }
}
export default withPayload({
  generateBuildId: async () => buildLabel,
  env: { NEXT_PUBLIC_BUILD_AT: new Date().toISOString(), NEXT_PUBLIC_BUILD_LABEL: buildLabel, NEXT_PUBLIC_COMMIT_SHA: commit || '' },
  output: 'standalone',
  distDir: process.env.NEXT_DIST_DIR || '.next',
  outputFileTracingExcludes: {
    '/*': ['./.data/**/*', './.env*', './tests/**/*', './scripts/**/*'],
  },
  outputFileTracingIncludes: { '/*': ['./src/lib/flights/fr24_fetch.py', './src/lib/flights/variflight_fetch.py'] },
  poweredByHeader: false,
  // Beta builds opt out of indexing at the framework layer; Nginx adds the same header at the edge.
  async headers() {
    if (process.env.SITE_ENV !== 'beta') return []
    return [{ source: '/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }] }]
  },
  turbopack: { root: dirname(fileURLToPath(import.meta.url)) },
  // Build in CI/local; the 2 GB production host only runs the resulting image.
  experimental: { cpus: 2 },
})
