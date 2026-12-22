import { cache, type ReactNode } from 'react'
import { getLocale, getTranslator } from '@/lib/i18n/server'
import { manualTranslation, type Locale } from '@/lib/i18n/core'
import { translatedPost } from '@/lib/i18n/content'
import Localized from '@/components/Localized'
import BlogAckButton from '@/components/BlogAckButton'
import BlogCodeBlock from '@/components/BlogCodeBlock'
import { imageURL } from '@/lib/assets'
import { isTripPublic, resolvePostOgImage } from '@/lib/blog-post'
import { createHeadingIdAllocator, extractCodeText, extractHeadings } from '@/lib/blog-rich-text'
import { isBeta, siteOrigin } from '@/lib/site-env'
import { readThroughCache } from '@/lib/server-cache'
import { blogPostingJsonLd, serializeJsonLd } from '@/lib/structured-data'
import TyreCompound from '@/components/TyreCompound'
import { compoundFor, readingLabel, richTextContent } from '@/lib/paddock'
import TitleReveal from '@/components/TitleReveal'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getPayload } from 'payload'
import config from '@payload-config'
import { RichText, type JSXConvertersFunction } from '@payloadcms/richtext-lexical/react'
import type { Album, Media, Post, Trip } from '@/payload-types'
import { publicPhoto } from '@/lib/gallery'

const CATEGORY_LABELS: Record<string, string> = {
  '技术': '@i18n:blog.category.tech@',
  '赛车': '@i18n:blog.category.racing@',
  '航空': '@i18n:blog.category.aviation@',
  '生活': '@i18n:blog.category.life@',
}

function collectHeadingText(node: unknown): string {
  if (!node || typeof node !== 'object') return ''
  const item = node as { type?: string; text?: string; children?: unknown[] }
  if (typeof item.text === 'string') return item.text
  if (item.type === 'linebreak' || item.type === 'tab') return ' '
  if (!Array.isArray(item.children)) return ''
  return item.children.map(collectHeadingText).join('')
}

function createConverters(locale: Locale): JSXConvertersFunction {
  const allocateHeadingId = createHeadingIdAllocator()
  return ({ defaultConverters }) => ({
    ...defaultConverters,
    heading: ({ node, nodesToJSX }) => {
      const children = nodesToJSX({ nodes: node.children })
      const Tag = node.tag as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'
      if (node.tag === 'h2' || node.tag === 'h3') {
        const text = collectHeadingText(node).replace(/\s+/g, ' ').trim()
        const id = text ? allocateHeadingId(text) : undefined
        return <Tag id={id}>{children as ReactNode}</Tag>
      }
      return <Tag>{children as ReactNode}</Tag>
    },
    code: ({ node }) => {
      const { code, language } = extractCodeText(node)
      return <BlogCodeBlock code={code} language={language} />
    },
    upload: ({ node }) => {
      if (node.relationTo !== 'media' || typeof node.value !== 'object') return null
      const photo = publicPhoto(node.value as Media)
      if (!photo) return null
      if (photo.video) return <Localized><a href={photo.src}>{photo.alt}</a></Localized>
      const alt = typeof node.fields?.alt === 'string' ? node.fields.alt : photo.alt
      return <Localized><img data-i18n="off" src={photo.display} srcSet={photo.srcSet} sizes="(max-width: 900px) 100vw, 900px" width={photo.width} height={photo.height} alt={alt} loading="lazy" /></Localized>
    },
    blocks: {
      ...defaultConverters.blocks,
      trip: ({ node }: { node: { fields?: { trip?: number | Trip | null } } }) => {
        const rawTrip = node.fields?.trip
        if (!rawTrip || typeof rawTrip !== 'object' || !isTripPublic(rawTrip)) return null
        const cover = publicPhoto(rawTrip.cover)
        return (
          <Localized>
            <aside className="journal-embed journal-embed-trip">
              {cover && !cover.video && (
                <img
                  className="journal-embed-media"
                  data-i18n="off"
                  src={cover.thumbnail}
                  width={cover.width}
                  height={cover.height}
                  alt={cover.alt || rawTrip.title}
                  loading="lazy"
                />
              )}
              <div className="journal-embed-body">
                <span className="kicker">TRIP</span>
                <strong data-i18n="off">{rawTrip.title}</strong>
                {rawTrip.description && <p data-i18n="off">{rawTrip.description}</p>}
                <Link href={`/trips/${encodeURIComponent(rawTrip.slug)}`}>{'@i18n:trips.viewTrip@'} →</Link>
              </div>
            </aside>
          </Localized>
        )
      },
      album: ({ node }: { node: { fields?: { album?: number | Album | null } } }) => {
        const rawAlbum = node.fields?.album
        if (!rawAlbum || typeof rawAlbum !== 'object' || rawAlbum._status === 'draft') return null
        let cover = publicPhoto(rawAlbum.cover)
        if (!cover || cover.video) {
          cover = null
          for (const entry of rawAlbum.photos || []) {
            const candidate = publicPhoto(entry.image)
            if (candidate && !candidate.video) {
              cover = candidate
              break
            }
          }
        }
        const title = manualTranslation(rawAlbum.title, rawAlbum.titleEn, locale)
        const description = manualTranslation(rawAlbum.description || '', rawAlbum.descriptionEn, locale)
        return (
          <Localized>
            <aside className="journal-embed journal-embed-album">
              {cover && (
                <img
                  className="journal-embed-media"
                  data-i18n="off"
                  src={cover.thumbnail}
                  width={cover.width}
                  height={cover.height}
                  alt={cover.alt || title}
                  loading="lazy"
                />
              )}
              <div className="journal-embed-body">
                <span className="kicker">FURSUIT FRIDAY</span>
                <strong data-i18n="off">{title}</strong>
                {description && <p data-i18n="off">{description}</p>}
                <Link href={`/fursuitfriday?album=${encodeURIComponent(rawAlbum.slug)}`}>
                  {"@i18n:nav.fursuitFriday@"} →
                </Link>
              </div>
            </aside>
          </Localized>
        )
      },
    },
  })
}

export const dynamic = 'force-dynamic'

const getPost = cache(async (slug: string, locale: Locale) => {
  const payload = await getPayload({ config })
  const result = await payload.find({ collection: 'posts', overrideAccess: false, depth: 2, where: { slug: { equals: slug } }, limit: 1 })
  return result.docs[0] && translatedPost(result.docs[0], locale)
})

const getAdjacentPosts = cache(async (slug: string, locale: Locale) => {
  const docs = await readThroughCache(`site:posts-nav:${isBeta ? 'beta' : 'prod'}`, 30_000, async () => {
    const payload = await getPayload({ config })
    const res = await payload.find({
      collection: 'posts',
      overrideAccess: false,
      depth: 0,
      sort: '-date',
      pagination: false,
      select: { slug: true, title: true, titleEn: true, date: true },
    })
    return res.docs as Pick<Post, 'slug' | 'title' | 'titleEn' | 'date'>[]
  })
  const index = docs.findIndex(item => item.slug === slug)
  if (index < 0) return { newer: null, older: null }
  const format = (item?: Pick<Post, 'slug' | 'title' | 'titleEn' | 'date'>) =>
    item ? { slug: item.slug, title: manualTranslation(item.title, item.titleEn, locale), date: item.date } : null
  return {
    newer: format(docs[index - 1]),
    older: format(docs[index + 1]),
  }
})

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const locale = await getLocale()
  const post = await getPost(slug, locale)
  const t = await getTranslator()
  const origin = siteOrigin()
  const canonical = `${origin}/blog/${encodeURIComponent(slug)}`
  const ogImage = resolvePostOgImage(post?.cover, origin, imageURL('/social/paddock-og.png'))
  return {
    title: post?.title || t('ui.articleNotFound'),
    description: post?.excerpt || undefined,
    alternates: { canonical },
    openGraph: {
      title: post?.title || t('ui.articleNotFound'),
      description: post?.excerpt || t('ui.meraksLogbook'),
      type: 'article',
      url: canonical,
      images: [{ url: ogImage, width: 1200, height: 630 }],
      ...(post ? { publishedTime: post.date, modifiedTime: post.updatedAt } : {}),
    },
    twitter: { card: 'summary_large_image', title: post?.title, description: post?.excerpt || undefined, images: [ogImage] },
  }
}

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const locale = await getLocale()
  const post = await getPost(slug, locale)
  if (!post) notFound()

  const payload = await getPayload({ config })
  const [adjacent, ackResult] = await Promise.all([
    getAdjacentPosts(post.slug, locale),
    payload.count({
      collection: 'paddock-signals',
      where: { and: [{ kind: { equals: 'radio' } }, { subject: { equals: `post:${post.slug}` } }] },
      overrideAccess: true,
    }),
  ])

  const headings = extractHeadings(post.body)
  const plain = richTextContent(post.body)
  const compound = compoundFor(plain, post.compound)
  const origin = siteOrigin()
  const ogImage = resolvePostOgImage(post.cover, origin, imageURL('/social/paddock-og.png'))

  const relatedTrips = (post.relatedTrips || []).filter(
    (item): item is Trip => typeof item === 'object' && item !== null && isTripPublic(item),
  )
  const relatedAlbums = (post.relatedAlbums || []).filter(
    (item): item is Album => typeof item === 'object' && item !== null && item._status !== 'draft',
  )

  return (
    <Localized>
    <article className="journal-post">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(
            blogPostingJsonLd({
              origin,
              slug: post.slug,
              title: post.title,
              description: post.excerpt,
              datePublished: post.date,
              dateModified: post.updatedAt,
              image: ogImage,
              category: post.category,
              inLanguage: locale,
            }),
          ),
        }}
      />
      <Link className="quiet-link" href="/blog">{'@i18n:blog.back@'}</Link>
      <header>
        <p className="kicker">
          {post.date.slice(0, 10).replaceAll('-', '.')} / {readingLabel(plain)}
          {post.category && (
            <>
              {' / '}
              <Link href={`/blog?category=${encodeURIComponent(post.category)}`}>
                {CATEGORY_LABELS[post.category] || post.category}
              </Link>
            </>
          )}
        </p>
        <TyreCompound compound={compound} />
        <h1 data-i18n="off"><TitleReveal text={post.title} translateText={false} /></h1>
        {post.excerpt && <p data-i18n="off">{post.excerpt}</p>}
      </header>

      {headings.length >= 2 && (
        <details className="journal-toc" open>
          <summary>{'@i18n:blog.toc@'}</summary>
          <nav aria-label="@i18n:blog.toc@">
            <ol data-i18n="off">
              {headings.map((heading, index) => (
                <li key={heading.id} data-level={heading.level}>
                  <a href={`#${heading.id}`}>
                    <span>{String(index + 1).padStart(2, '0')}</span>
                    <b>{heading.text}</b>
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </details>
      )}

      <div data-i18n="off">
        <RichText converters={createConverters(locale)} data={post.body} className="journal-body" />
      </div>

      <BlogAckButton slug={post.slug} initialCount={ackResult.totalDocs} />

      {(relatedTrips.length > 0 || relatedAlbums.length > 0) && (
        <section className="journal-related" aria-label="@i18n:blog.relatedArchives@">
          <p className="kicker">{'@i18n:blog.relatedArchives@'}</p>
          <div className="journal-related-grid">
            {relatedTrips.map(trip => {
              const tripCover = publicPhoto(trip.cover)
              return (
                <Link className="journal-related-card" href={`/trips/${encodeURIComponent(trip.slug)}`} key={`trip-${trip.id}`}>
                  {tripCover && !tripCover.video && (
                    <img
                      className="journal-related-thumb"
                      data-i18n="off"
                      src={tripCover.thumbnail}
                      width={tripCover.width}
                      height={tripCover.height}
                      alt={tripCover.alt || trip.title}
                      loading="lazy"
                    />
                  )}
                  <div className="journal-related-body">
                    <span className="kicker">TRIP DOSSIER</span>
                    <strong data-i18n="off">{trip.title}</strong>
                    {trip.description && <p data-i18n="off">{trip.description}</p>}
                  </div>
                </Link>
              )
            })}
            {relatedAlbums.map(album => {
              const albumTitle = manualTranslation(album.title, album.titleEn, locale)
              let albumCover = publicPhoto(album.cover)
              if (!albumCover || albumCover.video) {
                albumCover = null
                for (const entry of album.photos || []) {
                  const candidate = publicPhoto(entry.image)
                  if (candidate && !candidate.video) {
                    albumCover = candidate
                    break
                  }
                }
              }
              return (
                <Link className="journal-related-card" href={`/fursuitfriday?album=${encodeURIComponent(album.slug)}`} key={`album-${album.id}`}>
                  {albumCover && (
                    <img
                      className="journal-related-thumb"
                      data-i18n="off"
                      src={albumCover.thumbnail}
                      width={albumCover.width}
                      height={albumCover.height}
                      alt={albumCover.alt || albumTitle}
                      loading="lazy"
                    />
                  )}
                  <div className="journal-related-body">
                    <span className="kicker">FURSUIT FRIDAY · {album.date?.slice(0, 10).replaceAll('-', '.')}</span>
                    <strong data-i18n="off">{albumTitle}</strong>
                  </div>
                </Link>
              )
            })}
          </div>
        </section>
      )}

      <footer className="journal-post-footer">
        {(adjacent.newer || adjacent.older) && (
          <nav className="journal-adjacent" aria-label="@i18n:blog.adjacentPosts@">
            {adjacent.newer ? (
              <Link className="journal-adjacent-link" href={`/blog/${encodeURIComponent(adjacent.newer.slug)}`}>
                <span className="kicker">← {'@i18n:blog.newerPost@'}</span>
                <strong data-i18n="off">{adjacent.newer.title}</strong>
              </Link>
            ) : <span />}
            {adjacent.older ? (
              <Link className="journal-adjacent-link is-next" href={`/blog/${encodeURIComponent(adjacent.older.slug)}`}>
                <span className="kicker">{'@i18n:blog.olderPost@'} →</span>
                <strong data-i18n="off">{adjacent.older.title}</strong>
              </Link>
            ) : <span />}
          </nav>
        )}
        <div className="journal-footer-links">
          <Link href="/blog">{'@i18n:blog.readMore@'}</Link>
          <a href="/feed.xml">RSS 2.0 ↗</a>
        </div>
      </footer>
    </article>
    </Localized>
  )
}
