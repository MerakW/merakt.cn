import { resolveSiteEnv, siteOrigin } from './site-env'

export type SecurityEnv = Record<string, string | undefined>

/** Determine whether Payload auth cookies should set the Secure attribute. */
export function isSecureAuthCookie(env: SecurityEnv = process.env): boolean {
  if (resolveSiteEnv(env.SITE_ENV) === 'beta') {
    if (!env.SERVER_URL) return siteOrigin().startsWith('https:')
    try { return new URL(env.SERVER_URL).protocol === 'https:' } catch { return false }
  }
  const raw = env.SERVER_URL
  if (!raw) return false
  try { return new URL(raw).protocol === 'https:' } catch { return false }
}

/** Resolve allowed CSRF origins for Payload auth cookies across prod, beta, and local/LAN preview. */
export function resolveCsrfOrigins(env: SecurityEnv = process.env): string[] {
  if (resolveSiteEnv(env.SITE_ENV) === 'beta') {
    return [env.SERVER_URL ? new URL(env.SERVER_URL).origin : siteOrigin()]
  }
  const raw = env.SERVER_URL || 'http://127.0.0.1:3000'
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    url = new URL('http://127.0.0.1:3000')
  }
  const origin = url.origin
  if (env.LOCAL_PREVIEW === '1') {
    return [...new Set([origin, 'http://127.0.0.1:3003', 'http://localhost:3003'])]
  }
  if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
    const port = url.port ? `:${url.port}` : ''
    return [...new Set([origin, `${url.protocol}//127.0.0.1${port}`, `${url.protocol}//localhost${port}`])]
  }
  return [origin]
}
