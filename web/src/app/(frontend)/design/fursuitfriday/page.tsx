import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { notFound } from 'next/navigation'
import LiquidGlassDock from '@/components/LiquidGlassDock'
import PhotoGallery from '@/components/PhotoGallery'
import type { GalleryAlbum } from '@/lib/gallery'
import '../../fursuitfriday/contact.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Fursuit Friday · Contact Sheet', robots: { index: false, follow: false } }

export default async function PrintPreview() {
  if (process.env.NODE_ENV !== 'development') notFound()
  const file = join(process.cwd(), '.data/flight-bento-apple/gallery-public.json')
  const data = await readFile(file, 'utf8').catch(() => null)
  if (!data) notFound()
  const albums: GalleryAlbum[] = JSON.parse(data)
  if (!albums.length) notFound()
  return (
    <>
      <LiquidGlassDock active="/fursuitfriday" />
      <PhotoGallery albums={albums} />
    </>
  )
}
