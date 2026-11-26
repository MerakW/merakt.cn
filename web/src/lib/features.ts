import { cache } from 'react'
import type { Payload } from 'payload'
import { SITE_ENV, type SiteEnv } from './site-env'

type FlagRow = {
  key?: string | null
  production?: boolean | null
  beta?: boolean | null
}

export type FeatureFlagList = { flags?: FlagRow[] | null } | null | undefined

/** Missing keys fail closed; each environment reads its own column. */
export function resolveFeature(flags: FeatureFlagList, key: string, env: SiteEnv = SITE_ENV): boolean {
  const row = flags?.flags?.find(flag => flag.key === key)
  if (!row) return false
  return env === 'beta' ? row.beta === true : row.production === true
}

/**
 * Per-request cache. Pages are force-dynamic, so a changed switch takes effect on the next request.
 * Callers run on the server only; the full flag list never reaches the browser.
 */
const loadFlags = cache(async (payload: Payload) => payload.findGlobal({
  slug: 'feature-flags',
  overrideAccess: true,
  depth: 0,
}) as Promise<FeatureFlagList>)

export async function isFeatureEnabled(payload: Payload, key: string): Promise<boolean> {
  return resolveFeature(await loadFlags(payload), key)
}
