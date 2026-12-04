import { cache } from 'react'
import { getLocale, getTranslator } from '@/lib/i18n/server'
import { manualTranslation, type Locale } from '@/lib/i18n/core'
import { translatedPost } from '@/lib/i18n/content'
import Localized from '@/components/Localized'
import { imageURL } from '@/lib/assets'
import { isTripPublic, resolvePostOgImage } from '@/lib/blog-post'
import { siteOrigin } from '@/lib/site-env'
import TyreCompound from '@/components/TyreCompound'
import { compoundFor, readingLabel, richTextContent } from '@/lib/paddock'
import TitleReveal from '@/components/TitleReveal'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getPayload } from 'payload'
import config from '@payload-config'
import { RichText, type JSXConvertersFunction } from '@payloadcms/richtext-lexical/react'
import type { Album, Media, Trip } from '@/payload-types'
import { publicPhoto } from '@/lib/gallery'

function createConverters(locale: Locale): JSXConvertersFunction {
  return ({ defaultConverters }) => ({
    ...defaultConverters,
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
                <Link href="/flights">{"@i18n:flights.title@"} →</Link>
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
export async function generateMetadata({ params }: { params: Promise<{slug: string}> }) {
  const { slug } = await params
  const locale = await getLocale()
  const post = await getPost(slug, locale)
  const t = await getTranslator()
  const origin = siteOrigin()
  const ogImage = resolvePostOgImage(post?.cover, origin, imageURL('/social/paddock-og.png'))
  return { title: post?.title || t("ui.articleNotFound"), description: post?.excerpt || undefined, openGraph: { title: post?.title || t("ui.articleNotFound"), description: post?.excerpt || t("ui.meraksLogbook"), type: 'article', url: `${origin}/blog/${encodeURIComponent(slug)}`, images: [{url:ogImage,width:1200,height:630}], ...(post?{publishedTime:post.date,modifiedTime:post.updatedAt}:{}) }, twitter: {card:'summary_large_image',title:post?.title,description:post?.excerpt||undefined,images:[ogImage]} }
}
export default async function PostPage({ params }: { params: Promise<{slug: string}> }) {
  const { slug } = await params
  const locale = await getLocale()
  const post = await getPost(slug, locale)
  if (!post) notFound()
  return <article className="journal-post"><Link className="quiet-link" href="/blog">{"@i18n:blog.back@"}</Link><header><p className="kicker">{post.date.slice(0,10).replaceAll('-','.')} / {readingLabel(richTextContent(post.body))}</p><TyreCompound compound={compoundFor(richTextContent(post.body),post.compound)}/><h1 data-i18n="off"><TitleReveal text={post.title} translateText={false} /></h1>{post.excerpt && <p data-i18n="off">{post.excerpt}</p>}</header><div data-i18n="off"><RichText converters={createConverters(locale)} data={post.body} className="journal-body" /></div><footer><Link href="/blog">{"@i18n:blog.readMore@"}</Link></footer></article>
}
