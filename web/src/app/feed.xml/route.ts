import { getPayload } from 'payload'
import config from '@payload-config'
import { resolvePostOgImage } from '@/lib/blog-post'
import { richTextContent } from '@/lib/paddock'
import { buildRssXml } from '@/lib/rss'
import { isBeta, siteOrigin } from '@/lib/site-env'

export const dynamic = 'force-dynamic'

function summarizeBody(body: unknown, maxLength = 240): string {
  const plain = richTextContent(body).replace(/\s+/g, ' ').trim()
  if (plain.length <= maxLength) return plain
  return plain.slice(0, maxLength - 1).trimEnd() + '…'
}

export async function GET() {
  const origin = siteOrigin()
  const payload = await getPayload({ config })
  const { docs } = await payload.find({
    collection: 'posts',
    overrideAccess: false,
    depth: 1,
    sort: '-date',
    limit: 50,
  })

  const fallbackSentinel = '__NO_ENCLOSURE__'
  const items = docs
    .filter(post => Boolean(post.slug))
    .map(post => {
      const link = `${origin}/blog/${encodeURIComponent(post.slug)}`
      const coverUrl = resolvePostOgImage(post.cover, origin, fallbackSentinel)
      const description = post.excerpt?.trim() || summarizeBody(post.body)
      return {
        title: post.title,
        link,
        guid: link,
        pubDate: post.date,
        description,
        category: post.category || undefined,
        enclosureUrl: coverUrl !== fallbackSentinel ? coverUrl : undefined,
      }
    })

  const xml = buildRssXml({
    origin,
    title: 'Merak · 数字围场',
    description: '住在杭州，喜欢航空、F1 和 Furry。个人航程日志、Fursuit Friday 与日常记录。',
    language: 'zh-CN',
    items,
  })

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': isBeta ? 'no-store' : 'public, max-age=300, stale-while-revalidate=600',
      ...(isBeta ? { 'X-Robots-Tag': 'noindex, nofollow' } : {}),
    },
  })
}
