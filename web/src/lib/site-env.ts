export type SiteEnv = 'production' | 'beta'

/** Unknown values are rejected instead of silently behaving as production. */
export function resolveSiteEnv(value: string | undefined): SiteEnv {
  if (!value || value === 'production') return 'production'
  if (value === 'beta') return 'beta'
  throw new Error(`SITE_ENV 无效：${value}。只允许 production 或 beta。`)
}

export const SITE_ENV: SiteEnv = resolveSiteEnv(process.env.SITE_ENV)
export const isBeta = SITE_ENV === 'beta'

/** Canonical public origin; SERVER_URL is required by the deployment environment. */
export function siteOrigin(): string {
  if (isBeta && !process.env.SERVER_URL) throw new Error('Beta 必须设置独立的 SERVER_URL。')
  const raw = process.env.SERVER_URL || 'https://merakt.cn'
  let url: URL
  try { url = new URL(raw) } catch { throw new Error(`SERVER_URL 无效：${raw}`) }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    throw new Error(`SERVER_URL 必须是纯 HTTPS/HTTP 源地址：${raw}`)
  }
  if (isBeta && ['merakt.cn', 'www.merakt.cn'].includes(url.hostname)) throw new Error('Beta 的 SERVER_URL 不能使用正式域名。')
  return url.origin
}
