import test from 'node:test'
import assert from 'node:assert/strict'
import { isTripPublic, resolvePostOgImage } from '../src/lib/blog-post'
import type { Media } from '../src/payload-types'

test('isTripPublic checks publication status, visibility, and scheduled release time', () => {
  const now = new Date('2026-12-04T12:00:00Z')
  assert.equal(isTripPublic({ visibility: 'public', _status: 'published' }, now), true)
  assert.equal(isTripPublic({ visibility: 'public', _status: 'draft' }, now), false)
  assert.equal(isTripPublic({ visibility: 'private', _status: 'published' }, now), false)
  assert.equal(
    isTripPublic({ visibility: 'scheduled', publishAt: '2026-12-04T11:00:00Z', _status: 'published' }, now),
    true,
  )
  assert.equal(
    isTripPublic({ visibility: 'scheduled', publishAt: '2026-12-04T13:00:00Z', _status: 'published' }, now),
    false,
  )
})

test('resolvePostOgImage resolves public cover URLs and falls back on private or missing covers', () => {
  const fallback = 'https://cos.merakt.cn/social/paddock-og.png'
  assert.equal(resolvePostOgImage(null, 'https://merakt.cn', fallback), fallback)
  assert.equal(resolvePostOgImage(12, 'https://merakt.cn', fallback), fallback)

  const privateCover = {
    id: 1,
    alt: 'Private cover',
    visibility: 'private',
    filename: 'private.webp',
    updatedAt: '',
    createdAt: '',
  } as Media
  assert.equal(resolvePostOgImage(privateCover, 'https://merakt.cn', fallback), fallback)

  const publicCover = {
    id: 2,
    alt: 'Public cover',
    visibility: 'public',
    filename: 'cover.webp',
    sizes: { display: { filename: 'cover-1440.webp', width: 1440 } },
    updatedAt: '',
    createdAt: '',
  } as Media
  assert.equal(
    resolvePostOgImage(publicCover, 'https://merakt.cn', fallback),
    'https://merakt.cn/api/media/file/cover-1440.webp',
  )

  const absoluteCover = {
    id: 3,
    alt: 'COS cover',
    visibility: 'public',
    filename: 'cos-cover.webp',
    legacyPath: '/images/fursuitfriday/cover.webp',
    updatedAt: '',
    createdAt: '',
  } as Media
  assert.equal(
    resolvePostOgImage(absoluteCover, 'https://merakt.cn', fallback),
    'https://cos.merakt.cn/fursuitfriday/cover.webp',
  )

  const videoCover = {
    id: 4,
    alt: 'Video cover',
    visibility: 'public',
    filename: 'clip.mp4',
    mimeType: 'video/mp4',
    updatedAt: '',
    createdAt: '',
  } as Media
  assert.equal(resolvePostOgImage(videoCover, 'https://merakt.cn', fallback), fallback)
})
