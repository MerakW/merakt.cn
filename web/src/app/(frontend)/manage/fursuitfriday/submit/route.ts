import { preparePublishedPhoto } from '@/lib/photo-upload'
import { PHOTO_UPLOAD_MAX_BYTES } from '@/lib/photo-upload-limits'
import type { Media } from '@/payload-types'
import { createHash } from 'node:crypto'
import { getPayload } from 'payload'
import config from '@payload-config'
import { cosConfigured, uploadPhotoToCOS } from '@/lib/cos-upload'
import { isBeta } from '@/lib/site-env'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const MAX_BYTES = PHOTO_UPLOAD_MAX_BYTES
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export async function POST(request: Request) {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: request.headers })
  if (!user) return json({ error: '请先登录管理后台。' }, 401)
  if (request.headers.get('origin') !== new URL(payload.config.serverURL).origin) {
    return json({ error: '请从本站管理页面上传。' }, 403)
  }
  if (!isBeta && !cosConfigured()) return json({ error: '图片上传服务尚未配置。' }, 503)
  const contentType = request.headers.get('content-type') || ''
  if (!contentType.startsWith('multipart/form-data;')) return json({ error: '请选择图片并填写文案。' }, 415)
  const reader = request.body?.getReader()
  if (!reader) return json({ error: '未收到图片。' }, 400)
  let form: FormData
  try {
    const chunks: Uint8Array[] = []
    let size = 0
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_BYTES + 64 * 1024) { await reader.cancel(); return json({ error: '图片不能超过 100 MB。' }, 413) }
      chunks.push(value)
    }
    form = await new Response(new Uint8Array(Buffer.concat(chunks)), { headers: { 'Content-Type': contentType } }).formData()
  } catch { return json({ error: '无法读取上传内容，请重新选择图片。' }, 400) }
  let photographers: number[] = []
  try {
    const values: unknown = JSON.parse(String(form.get('photographers') || '[]'))
    if (!Array.isArray(values) || values.length > 100 || values.some(value => !/^\d+$/.test(String(value)))) throw new Error()
    photographers = [...new Set(values.map(Number))]
    if (photographers.length) {
      const found = await payload.find({ collection: 'photographers', user, overrideAccess: false, pagination: false, where: { id: { in: photographers } } })
      if (found.totalDocs !== photographers.length) throw new Error()
    }
  } catch { return json({ error: '请选择有效的摄影师。' }, 400) }
  const file = form.get('image')
  const captionEn = String(form.get('captionEn') || '').trim()
  if (captionEn.length > 10_000) return json({ error: '英文配文不能超过 10,000 字。' }, 400)
  const caption = String(form.get('caption') || '').trim()
  const date = String(form.get('date') || '')
  if (!(file instanceof File) || !file.size || file.size > MAX_BYTES) return json({ error: '请选择一张 100 MB 以内的图片。' }, 400)
  if (!caption || caption.length > 10_000) return json({ error: '请填写 1–10,000 字的文案。' }, 400)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
    return json({ error: '记录日期无效。' }, 400)
  }
  const original = Buffer.from(await file.arrayBuffer())
  const id = createHash('sha256').update(original).update('\0' + caption + '\0' + date + (captionEn ? '\0' + captionEn : '') + (photographers.length ? '\0' + photographers.join(',') : '')).digest('hex').slice(0, 32)
  const slug = 'photo-' + id
  const existing = await payload.find({ collection: 'albums', user, overrideAccess: false, depth: 0, limit: 1, where: { slug: { equals: slug } } })
  if (existing.docs[0]) return json({ url: `/fursuitfriday?album=${slug}`, duplicate: true })
  let image: Buffer
  let exposure: Media['exposure']
  try {
    const prepared = await preparePublishedPhoto(original)
    if (!prepared) return json({ error: '请选择静态 JPG、PNG、WebP 或 AVIF 图片。' }, 415)
    image = prepared.image
    exposure = prepared.exposure
  } catch { return json({ error: '图片无法处理，或超过 1.2 亿像素。请换一张图片。' }, 400) }
  const key = `fursuitfriday/upload-${id}.webp`
  // Beta keeps new uploads on its own disk; it never writes to the production bucket.
  if (!isBeta) {
    try { await uploadPhotoToCOS(key, image) }
    catch (error) { return json({ error: error instanceof Error ? error.message : '图片上传失败，未发布相册。' }, 502) }
  }
  const title = caption.split('\n')[0].slice(0, 100)
  const credit = caption.match(/(?:📷|摄影)\s*[：:]\s*([^\n]+)/)?.[1]?.trim()
  const legacyPath = isBeta ? undefined : '/images/' + key
  let transactionID: string | number | null
  try { transactionID = await payload.db.beginTransaction() }
  catch { return json({ error: '图片已上传，但后台暂时无法保存。请重试。' }, 503) }
  if (transactionID == null) return json({ error: '图片已上传，但后台暂时无法保存。请重试。' }, 503)
  const req = { transactionID, user }
  try {
    const media = await payload.create({ collection: 'media', user, overrideAccess: false, req,
      file: { data: image, name: `upload-${id}.webp`, mimetype: 'image/webp', size: image.length },
      data: { exposure, alt: title, altEn: captionEn.split('\n')[0].slice(0,100) || undefined, credit, visibility: 'public', ...(legacyPath ? { legacyPath } : {}) } })
    await payload.create({ collection: 'albums', user, overrideAccess: false, req,
      data: { title, slug, date, description: caption, titleEn: captionEn.split('\n')[0].slice(0,100) || undefined, descriptionEn: captionEn || undefined, photographer: credit, ...(photographers.length ? { photographers } : {}), cover: media.id,
        photos: [{ image: media.id, caption, captionEn: captionEn || undefined, ...(photographers.length ? { photographers } : { credit }) }], _status: 'published' } })
    await payload.db.commitTransaction(transactionID)
    return json({ url: `/fursuitfriday?album=${slug}`, bytes: image.length })
  } catch {
    await payload.db.rollbackTransaction(transactionID)
    return json({ error: '图片已上传，但相册保存失败。请重试；相同图片、文案和日期不会重复发布。' }, 500)
  }
}
