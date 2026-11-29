import { publicPhoto, type GalleryAlbum, type GalleryPhoto } from './gallery'
import { manualTranslation, type Locale } from './i18n/core'
import type { SiteSetting } from '@/payload-types'

export type HeroOrientation = 'portrait' | 'landscape'
export type HeroOrientationSetting = 'auto' | HeroOrientation

export interface HeroSlide {
  key: string
  id?: number
  src: string
  srcSet?: string
  width: number
  height: number
  ratio: number
  orientation: HeroOrientation
  alt: string
  credit?: string
  href: string
  focalX?: number
  focalY?: number
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Compute cover frame orientation and clamped aspect ratio from image dimensions and override setting. */
export function resolveHeroFrame(
  width: number,
  height: number,
  setting: HeroOrientationSetting = 'auto',
): { orientation: HeroOrientation; ratio: number } {
  const raw = width > 0 && height > 0 ? width / height : 1
  const orientation: HeroOrientation =
    setting === 'landscape' ? 'landscape'
    : setting === 'portrait' ? 'portrait'
    : raw > 1.05 ? 'landscape' : 'portrait'

  if (orientation === 'landscape') {
    const ratio = setting === 'landscape' && raw < 1.2 ? 4 / 3 : clamp(raw, 1.2, 1.85)
    return { orientation, ratio: Number(ratio.toFixed(4)) }
  }
  const ratio = setting === 'portrait' && raw > 1.05 ? 3 / 4 : clamp(raw, 0.66, 1.05)
  return { orientation, ratio: Number(ratio.toFixed(4)) }
}

function slideFromPhoto(
  photo: GalleryPhoto,
  key: string,
  href: string,
  setting: HeroOrientationSetting = 'auto',
): HeroSlide {
  const frame = resolveHeroFrame(photo.width, photo.height, setting)
  return {
    key,
    id: photo.id,
    src: photo.display,
    srcSet: photo.srcSet,
    width: photo.width,
    height: photo.height,
    ratio: frame.ratio,
    orientation: frame.orientation,
    alt: photo.alt,
    credit: photo.credit,
    href,
    focalX: photo.focalX,
    focalY: photo.focalY,
  }
}

export function selectHeroSlides({
  settings,
  albums,
  locale = 'zh-CN',
  fallbackSrc,
}: {
  settings: Partial<Pick<SiteSetting, 'heroImages' | 'heroImage' | 'featuredAlbum'>>
  albums: GalleryAlbum[]
  locale?: Locale
  fallbackSrc: string
}): HeroSlide[] {
  const photoLookup = new Map<number, { album: GalleryAlbum; photo: GalleryPhoto }>()
  const albumById = new Map<number, GalleryAlbum>()
  for (const album of albums) {
    albumById.set(album.id, album)
    for (const photo of album.photos) {
      if (!photo.video && !photoLookup.has(photo.id)) {
        photoLookup.set(photo.id, { album, photo })
      }
    }
  }

  const configuredSlides: HeroSlide[] = []
  for (const [index, row] of (settings.heroImages || []).entries()) {
    const photo = publicPhoto(row.image)
    if (!photo || photo.video) continue
    const mediaObj = typeof row.image === 'object' && row.image ? row.image : null
    const matched = photoLookup.get(photo.id)
    const albumSlug =
      typeof row.album === 'object' && row.album
        ? row.album.slug
        : typeof row.album === 'number'
          ? albumById.get(row.album)?.slug
          : matched?.album.slug
    const href = albumSlug ? `/fursuitfriday?album=${albumSlug}` : '/fursuitfriday'
    const localizedAlt = mediaObj ? manualTranslation(photo.alt, mediaObj.altEn, locale) : photo.alt
    const slide = slideFromPhoto(
      { ...photo, alt: localizedAlt, credit: matched?.photo.credit || photo.credit },
      row.id || `hero-${photo.id}-${index}`,
      href,
      row.orientation || 'auto',
    )
    configuredSlides.push(slide)
  }
  if (configuredSlides.length) return configuredSlides

  const legacyHero = publicPhoto(settings.heroImage)
  if (legacyHero && !legacyHero.video) {
    const mediaObj = typeof settings.heroImage === 'object' && settings.heroImage ? settings.heroImage : null
    const matched = photoLookup.get(legacyHero.id)
    const localizedAlt = mediaObj ? manualTranslation(legacyHero.alt, mediaObj.altEn, locale) : legacyHero.alt
    return [
      slideFromPhoto(
        { ...legacyHero, alt: localizedAlt, credit: matched?.photo.credit || legacyHero.credit },
        `legacy-hero-${legacyHero.id}`,
        '/fursuitfriday',
        'auto',
      ),
    ]
  }

  const featuredId = typeof settings.featuredAlbum === 'object' ? settings.featuredAlbum?.id : settings.featuredAlbum
  const selectedAlbum = featuredId ? albumById.get(featuredId) : undefined
  if (selectedAlbum) {
    const photos = selectedAlbum.photos.filter(photo => !photo.video).slice(0, 8)
    if (photos.length) {
      return photos.map((photo, index) =>
        slideFromPhoto(
          photo,
          `featured-${selectedAlbum.id}-${photo.id}-${index}`,
          `/fursuitfriday?album=${selectedAlbum.slug}`,
          'auto',
        ),
      )
    }
  }

  const recentSlides: HeroSlide[] = []
  for (const album of albums) {
    const first = album.photos.find(photo => !photo.video)
    if (!first) continue
    recentSlides.push(
      slideFromPhoto(first, `album-${album.id}-${first.id}`, `/fursuitfriday?album=${album.slug}`, 'auto'),
    )
    if (recentSlides.length >= 6) break
  }
  if (recentSlides.length) return recentSlides

  return [
    {
      key: 'fallback',
      src: fallbackSrc,
      width: 600,
      height: 600,
      ratio: 1,
      orientation: 'portrait',
      alt: '@i18n:ui.meraksBlueAndWhiteFoxCharacter@',
      href: '/fursuitfriday',
    },
  ]
}
