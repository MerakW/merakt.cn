export type RssItem = {
  title: string
  link: string
  guid?: string
  pubDate: string
  description: string
  category?: string | null
  enclosureUrl?: string | null
  enclosureType?: string
}

export type RssFeedInput = {
  origin: string
  title: string
  description: string
  language?: string
  items: RssItem[]
  now?: Date
}

export function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, ch => {
    switch (ch) {
      case '&': return '&amp;'
      case '<': return '&lt;'
      case '>': return '&gt;'
      case '"': return '&quot;'
      case "'": return '&apos;'
      default: return ch
    }
  })
}

function safeCdata(value: string): string {
  return `<![CDATA[${value.replace(/\]\]>/g, ']]]]><![CDATA[>')}]]>`
}

function formatRfc822(value: string, fallback: Date): string {
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? new Date(parsed).toUTCString() : fallback.toUTCString()
}

function inferImageMimeType(url: string): string {
  const clean = url.split('?')[0].toLowerCase()
  if (clean.endsWith('.png')) return 'image/png'
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg'
  if (clean.endsWith('.gif')) return 'image/gif'
  if (clean.endsWith('.svg')) return 'image/svg+xml'
  return 'image/webp'
}

export function buildRssXml(feed: RssFeedInput): string {
  const origin = feed.origin.replace(/\/+$/, '')
  const now = feed.now ?? new Date()
  const latestItemDate = feed.items[0]?.pubDate
  const lastBuildDate = latestItemDate ? formatRfc822(latestItemDate, now) : now.toUTCString()
  const language = feed.language || 'zh-CN'

  const itemsXml = feed.items.map(item => {
    const guid = item.guid || item.link
    const enclosure = item.enclosureUrl
      ? `\n      <enclosure url="${escapeXml(item.enclosureUrl)}" type="${escapeXml(item.enclosureType || inferImageMimeType(item.enclosureUrl))}" length="0"/>`
      : ''
    const category = item.category
      ? `\n      <category>${escapeXml(item.category)}</category>`
      : ''
    return `    <item>
      <title>${escapeXml(item.title)}</title>
      <link>${escapeXml(item.link)}</link>
      <guid isPermaLink="true">${escapeXml(guid)}</guid>
      <pubDate>${escapeXml(formatRfc822(item.pubDate, now))}</pubDate>${category}
      <description>${safeCdata(item.description)}</description>${enclosure}
    </item>`
  }).join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(feed.title)}</title>
    <link>${escapeXml(origin)}</link>
    <description>${escapeXml(feed.description)}</description>
    <language>${escapeXml(language)}</language>
    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>
    <generator>Merak Digital Paddock</generator>
    <atom:link href="${escapeXml(`${origin}/feed.xml`)}" rel="self" type="application/rss+xml"/>
${itemsXml ? itemsXml + '\n' : ''}  </channel>
</rss>
`
}
