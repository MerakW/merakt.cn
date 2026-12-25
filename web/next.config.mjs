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
  ...(process.env.NEXT_PUBLIC_FLIGHT_PREVIEW === '1' ? { devIndicators: false } : {}),
  allowedDevOrigins: ['dev.merakt.cn'],
  generateBuildId: async () => buildLabel,
  env: { NEXT_PUBLIC_BUILD_AT: new Date().toISOString(), NEXT_PUBLIC_BUILD_LABEL: buildLabel, NEXT_PUBLIC_COMMIT_SHA: commit || '' },
  output: 'standalone',
  distDir: process.env.NEXT_DIST_DIR || '.next',
  outputFileTracingExcludes: {
    '/*': ['./.data/**/*', './.env*', './tests/**/*', './scripts/**/*'],
  },
  outputFileTracingIncludes: { '/*': ['./src/lib/flights/fr24_fetch.py', './src/lib/flights/variflight_fetch.py'] },
  poweredByHeader: false,
  // Apply baseline security headers everywhere; Beta also opts out of indexing at the framework layer.
  async headers() {
    const securityHeaders = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
    ]
    if (process.env.SITE_ENV === 'beta') {
      securityHeaders.push({ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' })
    }
    return [{ source: '/:path*', headers: securityHeaders }]
  },
  turbopack: { root: dirname(fileURLToPath(import.meta.url)) },
  // Build in CI/local; the 2 GB production host only runs the resulting image.
  experimental: { cpus: 2 },
})
