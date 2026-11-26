import type { MetadataRoute } from 'next'
import { isBeta } from '@/lib/site-env'

export default function robots(): MetadataRoute.Robots {
  if (isBeta) return { rules: { userAgent: '*', disallow: '/' } }
  return { rules: { userAgent: '*', allow: '/' } }
}
