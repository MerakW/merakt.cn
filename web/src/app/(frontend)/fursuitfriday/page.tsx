import LiquidGlassDock from '@/components/LiquidGlassDock'
import { translatedMetadata } from '@/lib/i18n/server'
import { getLocale } from '@/lib/i18n/server'
import PhotoGallery from '@/components/PhotoGallery'
import './contact.css'
import { getGallery } from '@/lib/gallery-server'

export const dynamic = 'force-dynamic'
export async function generateMetadata() { return translatedMetadata({ title: "@i18n:nav.fursuitFriday@", description: "@i18n:ui.meraksFursuitFriday@", alternates: { canonical: '/fursuitfriday' } }) }
export default async function GalleryPage({
  searchParams,
}: {
  searchParams: Promise<{ album?: string; year?: string; medium?: string; photographer?: string }>
}) {
  const [albums, params] = await Promise.all([getGallery(await getLocale()), searchParams])
  return (
    <>
      <LiquidGlassDock active="/fursuitfriday" />
      <PhotoGallery
        albums={albums}
        initialSlug={params.album}
        initialYear={params.year}
        initialMedium={params.medium}
        initialPhotographer={params.photographer}
      />
    </>
  )
}
