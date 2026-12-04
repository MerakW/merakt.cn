import type { MetadataRoute } from 'next'
import { isBeta, siteOrigin } from '@/lib/site-env'

export default function robots(): MetadataRoute.Robots {
  if (isBeta) return { rules: { userAgent: '*', disallow: '/' } }
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/admin', '/manage', '/api', '/pit-wall', '/design', '/status-preview', '/red-flag-preview', '/maintenance-preview'],
    },
    sitemap: `${siteOrigin()}/sitemap.xml`,
  }
}
