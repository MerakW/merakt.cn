import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import CoverCarousel, { HERO_AUTO_ADVANCE_MS } from '../src/components/CoverCarousel'
import { LocaleProvider } from '../src/components/Localized'
import { resolveHeroFrame, selectHeroSlides } from '../src/lib/home-hero'
import type { GalleryAlbum } from '../src/lib/gallery'
import type { Media } from '../src/payload-types'

const makeMedia = (id: number, overrides: Partial<Media> = {}): Media => ({
  id,
  alt: `媒体 ${id}`,
  altEn: `Media ${id}`,
  visibility: 'public',
  filename: `photo-${id}.jpg`,
  mimeType: 'image/jpeg',
  width: 900,
  height: 1200,
  updatedAt: '2026-11-30T00:00:00.000Z',
  createdAt: '2026-11-30T00:00:00.000Z',
  ...overrides,
})

const makeAlbum = (id: number, slug: string, photos: GalleryAlbum['photos']): GalleryAlbum => ({
  id,
  slug,
  title: `相册 ${id}`,
  date: `2026-11-${String(10 + id).padStart(2, '0')}`,
  description: '',
  photos,
})

test('resolveHeroFrame classifies portrait, square, landscape, clamped ratios and overrides', () => {
  assert.deepEqual(resolveHeroFrame(900, 1200), { orientation: 'portrait', ratio: 0.75 })
  assert.deepEqual(resolveHeroFrame(1000, 1000), { orientation: 'portrait', ratio: 1 })
  assert.deepEqual(resolveHeroFrame(1600, 1200), { orientation: 'landscape', ratio: 1.3333 })
  assert.deepEqual(resolveHeroFrame(1800, 1200), { orientation: 'landscape', ratio: 1.5 })
  assert.deepEqual(resolveHeroFrame(1920, 1080), { orientation: 'landscape', ratio: 1.7778 })
  assert.deepEqual(resolveHeroFrame(2400, 800), { orientation: 'landscape', ratio: 1.85 })
  assert.deepEqual(resolveHeroFrame(400, 1200), { orientation: 'portrait', ratio: 0.66 })

  assert.deepEqual(resolveHeroFrame(900, 1200, 'landscape'), { orientation: 'landscape', ratio: 1.3333 })
  assert.deepEqual(resolveHeroFrame(1600, 1200, 'portrait'), { orientation: 'portrait', ratio: 0.75 })
})

test('selectHeroSlides follows priority order, skips private/video media, localizes alt and inherits credits', () => {
  const albums: GalleryAlbum[] = [
    makeAlbum(1, 'november-walk', [
      {
        id: 10,
        src: '/api/media/file/p10.jpg',
        display: '/api/media/file/p10.jpg',
        thumbnail: '/api/media/file/p10.jpg',
        width: 1600,
        height: 1066,
        alt: '相册一',
        caption: '',
        credit: '熙帆',
        video: false,
      },
      {
        id: 11,
        src: '/api/media/file/p11.jpg',
        display: '/api/media/file/p11.jpg',
        thumbnail: '/api/media/file/p11.jpg',
        width: 900,
        height: 1200,
        alt: '相册二',
        caption: '',
        credit: '妄欢',
        video: false,
      },
    ]),
    makeAlbum(2, 'autumn-set', [
      {
        id: 20,
        src: '/api/media/file/p20.jpg',
        display: '/api/media/file/p20.jpg',
        thumbnail: '/api/media/file/p20.jpg',
        width: 1200,
        height: 1600,
        alt: '第二组',
        caption: '',
        video: false,
      },
    ]),
  ]

  // Priority 1: configured heroImages
  const configured = selectHeroSlides({
    settings: {
      heroImages: [
        { id: 's1', image: makeMedia(99, { visibility: 'private' }), orientation: 'auto' },
        { id: 's2', image: makeMedia(98, { mimeType: 'video/mp4', filename: 'clip.mp4' }), orientation: 'auto' },
        { id: 's3', image: makeMedia(10, { width: 1600, height: 1066, alt: '横版主图', altEn: 'Landscape hero', focalX: 40, focalY: 60 }), orientation: 'auto' },
        { id: 's4', image: makeMedia(30, { width: 900, height: 1200, alt: '指定竖版', altEn: 'Portrait hero' }), album: 2, orientation: 'portrait' },
      ],
      heroImage: makeMedia(40),
      featuredAlbum: 1,
    },
    albums,
    locale: 'en',
    fallbackSrc: '/fallback.webp',
  })
  assert.equal(configured.length, 2)
  assert.equal(configured[0].orientation, 'landscape')
  assert.equal(configured[0].alt, 'Landscape hero')
  assert.equal(configured[0].credit, '熙帆')
  assert.equal(configured[0].href, '/fursuitfriday?album=november-walk')
  assert.equal(configured[0].focalX, 40)
  assert.equal(configured[0].focalY, 60)
  assert.equal(configured[1].orientation, 'portrait')
  assert.equal(configured[1].href, '/fursuitfriday?album=autumn-set')

  // Priority 2: legacy heroImage supports landscape automatically
  const legacy = selectHeroSlides({
    settings: {
      heroImage: makeMedia(50, { width: 1920, height: 1080, alt: '旧版横图', altEn: 'Legacy landscape' }),
      featuredAlbum: 1,
    },
    albums,
    locale: 'en',
    fallbackSrc: '/fallback.webp',
  })
  assert.equal(legacy.length, 1)
  assert.equal(legacy[0].orientation, 'landscape')
  assert.equal(legacy[0].alt, 'Legacy landscape')

  // Priority 3: featuredAlbum
  const featured = selectHeroSlides({
    settings: { featuredAlbum: 1 },
    albums,
    locale: 'zh-CN',
    fallbackSrc: '/fallback.webp',
  })
  assert.equal(featured.length, 2)
  assert.equal(featured[0].href, '/fursuitfriday?album=november-walk')
  assert.equal(featured[1].id, 11)

  // Priority 4: recent albums (up to 6)
  const manyAlbums = Array.from({ length: 8 }, (_, index) =>
    makeAlbum(index + 1, `set-${index + 1}`, [
      {
        id: 100 + index,
        src: `/api/media/file/${index}.jpg`,
        display: `/api/media/file/${index}.jpg`,
        thumbnail: `/api/media/file/${index}.jpg`,
        width: index % 2 === 0 ? 900 : 1600,
        height: 1200,
        alt: `图 ${index}`,
        caption: '',
        video: false,
      },
    ]),
  )
  const recent = selectHeroSlides({ settings: {}, albums: manyAlbums, locale: 'zh-CN', fallbackSrc: '/fallback.webp' })
  assert.equal(recent.length, 6)
  assert.equal(recent[1].orientation, 'landscape')

  // Priority 5: fallback
  const fallback = selectHeroSlides({ settings: {}, albums: [], locale: 'en', fallbackSrc: '/fallback.webp' })
  assert.equal(fallback.length, 1)
  assert.equal(fallback[0].src, '/fallback.webp')
  assert.equal(fallback[0].orientation, 'portrait')
  assert.equal(fallback[0].ratio, 1)
})

test('CoverCarousel renders single vs multi-slide portrait/landscape markup cleanly in zh-CN and en', () => {
  assert.equal(HERO_AUTO_ADVANCE_MS, 4200)
  const singleHtml = renderToStaticMarkup(
    h(
      LocaleProvider,
      { locale: 'zh-CN' },
      h(CoverCarousel, {
        slides: [
          {
            key: 'one',
            id: 1,
            src: '/one.jpg',
            width: 900,
            height: 1200,
            ratio: 0.75,
            orientation: 'portrait',
            alt: '竖版测试',
            credit: '熙帆',
            href: '/fursuitfriday?album=one',
          },
        ],
      }),
    ),
  )
  assert.match(singleHtml, /data-orientation="portrait"/)
  assert.match(singleHtml, /data-carousel="false"/)
  assert.match(singleHtml, /data-ready="false"/)
  assert.match(singleHtml, /--cover-ratio:0\.75/)
  assert.match(singleHtml, /--cover-slide-duration:4200ms/)
  assert.doesNotMatch(singleHtml, /cover-carousel-bar/)
  assert.doesNotMatch(singleHtml, /@i18n:/)

  const multiEnHtml = renderToStaticMarkup(
    h(
      LocaleProvider,
      { locale: 'en' },
      h(CoverCarousel, {
        slides: [
          {
            key: 'land',
            id: 2,
            src: '/land.jpg',
            width: 1600,
            height: 1000,
            ratio: 1.6,
            orientation: 'landscape',
            alt: 'Landscape photo',
            credit: 'Merak',
            href: '/fursuitfriday?album=land',
          },
          {
            key: 'port',
            id: 3,
            src: '/port.jpg',
            width: 900,
            height: 1200,
            ratio: 0.75,
            orientation: 'portrait',
            alt: 'Portrait photo',
            href: '/fursuitfriday?album=port',
          },
        ],
      }),
    ),
  )
  assert.match(multiEnHtml, /data-orientation="landscape"/)
  assert.match(multiEnHtml, /data-carousel="true"/)
  assert.match(multiEnHtml, /data-ready="false"/)
  assert.match(multiEnHtml, /--cover-ratio:1\.6/)
  assert.match(multiEnHtml, /--cover-slide-duration:4200ms/)
  assert.match(multiEnHtml, /cover-carousel-bar/)
  assert.match(multiEnHtml, /01 \/ 02/)
  assert.match(multiEnHtml, /Show hero photo 1 of 2/)
  assert.match(multiEnHtml, /Previous hero photo/)
  assert.match(multiEnHtml, /Next hero photo/)
  assert.doesNotMatch(multiEnHtml, /@i18n:/)
})
