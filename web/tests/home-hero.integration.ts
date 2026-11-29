import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const directory = await mkdtemp(join(tmpdir(), 'merak-home-hero-'))
Object.assign(process.env, {
  NODE_ENV: 'production',
  MERAK_AUTO_MIGRATE: '1',
  PAYLOAD_SECRET: 'home-hero-qa-' + randomUUID(),
  DATABASE_URL: 'file:' + join(directory, 'test.db'),
  MEDIA_DIR: join(directory, 'media'),
  FLIGHT_SYNC_ENABLED: '0',
})

const { getPayload } = await import('payload')
const { default: config } = await import('../src/payload.config')
const { selectHeroSlides } = await import('../src/lib/home-hero')
const { getGallery } = await import('../src/lib/gallery-server')
const { default: sharp } = await import('sharp')

const payload = await getPayload({ config })

try {
  const portraitBuffer = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#2349ed' } }).png().toBuffer()
  const landscapeBuffer = await sharp({ create: { width: 640, height: 360, channels: 3, background: '#071225' } }).png().toBuffer()

  const portraitMedia = await payload.create({
    collection: 'media',
    data: { alt: '竖版首页测试图', altEn: 'Portrait hero test', visibility: 'public' },
    file: { data: portraitBuffer, name: 'portrait.png', mimetype: 'image/png', size: portraitBuffer.length },
  })
  const landscapeMedia = await payload.create({
    collection: 'media',
    data: { alt: '横版首页测试图', altEn: 'Landscape hero test', visibility: 'public' },
    file: { data: landscapeBuffer, name: 'landscape.png', mimetype: 'image/png', size: landscapeBuffer.length },
  })

  const album = await payload.create({
    collection: 'albums',
    data: {
      title: '首页测试相册',
      slug: 'home-hero-album',
      date: '2026-11-30',
      photos: [{ image: landscapeMedia.id }],
      _status: 'published',
    },
  })

  await payload.updateGlobal({
    slug: 'site-settings',
    data: {
      heroImages: [
        { image: landscapeMedia.id, album: album.id, orientation: 'auto' },
        { image: portraitMedia.id, orientation: 'portrait' },
      ],
    },
  })

  const settings = await payload.findGlobal({ slug: 'site-settings', depth: 2, overrideAccess: false })
  assert.equal(settings.heroImages?.length, 2)
  assert.equal(settings.heroImages?.[0].orientation, 'auto')
  assert.equal(settings.heroImages?.[1].orientation, 'portrait')

  const versions = await payload.findGlobalVersions({ slug: 'site-settings' })
  assert.equal(versions.docs[0].version.heroImages?.length, 2)

  const albums = await getGallery('en')
  const slides = selectHeroSlides({ settings, albums, locale: 'en', fallbackSrc: '/fallback.webp' })
  assert.equal(slides.length, 2)
  assert.equal(slides[0].orientation, 'landscape')
  assert.equal(slides[0].alt, 'Landscape hero test')
  assert.equal(slides[0].href, '/fursuitfriday?album=home-hero-album')
  assert.equal(slides[1].orientation, 'portrait')
  assert.equal(slides[1].alt, 'Portrait hero test')

  console.log('PASS: home hero carousel migration, site-settings persistence, versions, and landscape/portrait slide selection')
} finally {
  await payload.destroy()
  await rm(directory, { recursive: true, force: true })
}
