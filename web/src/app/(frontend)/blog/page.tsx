import LiquidGlassDock from '@/components/LiquidGlassDock'
import { translatedMetadata } from '@/lib/i18n/server'
import { getLocale } from '@/lib/i18n/server'
import { translatedPost } from '@/lib/i18n/content'
import Localized from '@/components/Localized'
import JournalIndex, { type JournalIndexItem } from '@/components/JournalIndex'
import { compoundFor, readingLabel, richTextContent } from '@/lib/paddock'
import TitleReveal from '@/components/TitleReveal'
import { getPayload } from 'payload'
import config from '@payload-config'

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  return translatedMetadata({ title: '@i18n:blog.title@', alternates: { canonical: '/blog' } })
}

export default async function BlogPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; compound?: string }>
}) {
  const [payload, locale, params] = await Promise.all([
    getPayload({ config }),
    getLocale(),
    searchParams,
  ])
  const { docs: originals, totalDocs } = await payload.find({
    collection: 'posts',
    overrideAccess: false,
    depth: 0,
    sort: '-date',
    pagination: false,
  })

  const items: JournalIndexItem[] = originals.map(raw => {
    const post = translatedPost(raw, locale)
    const plain = richTextContent(post.body)
    return {
      id: post.id,
      slug: post.slug,
      title: post.title,
      excerpt: post.excerpt,
      date: post.date,
      readingLabel: readingLabel(plain),
      compound: compoundFor(plain, post.compound),
      category: post.category || null,
    }
  })

  return (
    <Localized>
    <div className="journal-page">
      <LiquidGlassDock active="/blog" />
      <header className="journal-heading">
        <div className="journal-kicker-row">
          <p className="kicker">MERAK / LOGBOOK</p>
          <a className="journal-rss-link" href="/feed.xml">
            RSS 2.0 ↗
          </a>
        </div>
        <h1>
          <TitleReveal text="NOTES" />
          <br />
          <em>
            <TitleReveal text="ALONG THE WAY." />
          </em>
        </h1>
        <div>
          <p>{'@i18n:blog.intro@'}</p>
          <span>
            {String(totalDocs).padStart(2, '0')} {'@i18n:ui.entries@'}
          </span>
        </div>
      </header>
      <JournalIndex
        posts={items}
        initialCategory={params.category}
        initialCompound={params.compound}
      />
    </div>
    </Localized>
  )
}
