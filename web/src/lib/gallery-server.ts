import { cache } from 'react'
import type { Locale } from './i18n/core'
import { getPayload } from 'payload'
import config from '@payload-config'
import { publicAlbum } from './gallery'

const cachedGallery = cache(async (locale: Locale = 'zh-CN') => {
  const payload = await getPayload({ config })
  const records = []
  let page = 1
  for (;;) {
    const result = await payload.find({ collection: 'albums', overrideAccess: false, depth: 1, sort: '-date', limit: 100, page })
    records.push(...result.docs.flatMap(doc => { const item = publicAlbum(doc, locale); return item ? [item] : [] }))
    if (!result.hasNextPage) break
    page++
  }
  return records
})

export async function getGallery(locale: Locale = 'zh-CN') {
  return cachedGallery(locale)
}
