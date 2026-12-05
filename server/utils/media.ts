import { randomUUID } from 'node:crypto'
import { PutObjectCommand } from '@aws-sdk/client-s3'
import { aiEnabled, openaiClient } from './ai-writing'

/**
 * Pictures for what teachers make (shared/utils/authoring.ts): covers, slide backgrounds, word cards,
 * questions and answers. Three sources, as in the media picker: Unsplash photos (hotlinked, as Unsplash
 * asks, with the photographer credited and each use reported), the teacher's own uploads
 * (/api/storage/upload), and pictures the AI draws (saved to our storage).
 */

const UNSPLASH = 'https://api.unsplash.com'
const unsplashKey = () => String(useRuntimeConfig().unsplashAccessKey || '')
export const unsplashEnabled = () => !!unsplashKey()

export interface StockPhoto {
  id: string
  /** For the grid. */
  thumb: string
  /** What is saved and shown (about 1080px wide). */
  url: string
  alt: string
  color: string | null
  width: number
  height: number
  credit: { name: string, url: string }
  /** Reported when the photo is used (Unsplash's rule). */
  downloadLocation: string
}

const utm = 'utm_source=multilevel_uz&utm_medium=referral'
const asPhoto = (p: any): StockPhoto => ({
  id: String(p.id),
  thumb: String(p.urls?.small ?? p.urls?.thumb ?? ''),
  url: String(p.urls?.regular ?? p.urls?.full ?? ''),
  alt: String(p.alt_description ?? p.description ?? '').slice(0, 200),
  color: typeof p.color === 'string' ? p.color : null,
  width: Number(p.width) || 0,
  height: Number(p.height) || 0,
  credit: { name: String(p.user?.name ?? 'Unsplash'), url: `${String(p.user?.links?.html ?? 'https://unsplash.com')}?${utm}` },
  downloadLocation: String(p.links?.download_location ?? '')
})

// Unsplash allows 50 requests an hour on a new key: the same search is answered from memory for 30 minutes.
const cache = new Map<string, { at: number, value: { results: StockPhoto[], totalPages: number } }>()

/** Unsplash photos for a search (or popular ones for none), 24 a page. */
export async function searchStockPhotos(q: string, page: number) {
  if (!unsplashEnabled()) return { enabled: false, results: [] as StockPhoto[], totalPages: 0 }
  const query = q.trim().slice(0, 80)
  const p = Math.max(1, Math.min(20, Math.round(page) || 1))
  const key = `${query.toLowerCase()}|${p}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < 30 * 60_000) return { enabled: true, ...hit.value }
  const url = query
    ? `${UNSPLASH}/search/photos?${new URLSearchParams({ query, page: String(p), per_page: '24', content_filter: 'high' })}`
    : `${UNSPLASH}/photos?${new URLSearchParams({ page: String(p), per_page: '24', order_by: 'popular' })}`
  let data: any
  try {
    data = await $fetch(url, { headers: { 'Authorization': `Client-ID ${unsplashKey()}`, 'Accept-Version': 'v1' }, timeout: 10_000 })
  } catch (e: any) {
    console.warn('[media] Unsplash search failed:', e?.message ?? e)
    throw createError({ statusCode: 502, message: 'Unsplash did not answer. Try again in a minute.' })
  }
  const list = Array.isArray(data) ? data : Array.isArray(data?.results) ? data.results : []
  const value = { results: list.map(asPhoto).filter((x: StockPhoto) => x.url), totalPages: Array.isArray(data) ? 20 : Math.min(20, Number(data?.total_pages) || 1) }
  if (cache.size > 500) cache.clear()
  cache.set(key, { at: Date.now(), value })
  return { enabled: true, ...value }
}

/** Tells Unsplash a photo was used (its API guidelines ask for this on every use). */
export async function reportStockPhotoUse(downloadLocation: unknown) {
  const loc = String(downloadLocation ?? '')
  if (!unsplashEnabled() || !loc.startsWith(`${UNSPLASH}/photos/`)) return { ok: false }
  await $fetch(loc, { headers: { 'Authorization': `Client-ID ${unsplashKey()}`, 'Accept-Version': 'v1' }, timeout: 8000 }).catch(() => null)
  return { ok: true }
}

export const AI_IMAGE_MODEL = () => process.env.AI_IMAGE_MODEL || 'gpt-image-2.5-flare'
const AI_IMAGES_PER_DAY = 25
const drawn = new Map<string, { day: string, n: number }>()

/** A picture the AI draws for a teacher (a few a day each), saved to our storage. */
export async function drawPicture(user: { id: string }, prompt: unknown, shape: unknown) {
  const text = String(prompt ?? '').trim().slice(0, 600)
  if (text.length < 3) throw createError({ statusCode: 400, message: 'Say what to draw' })
  if (!aiEnabled()) throw createError({ statusCode: 503, message: 'The AI is not set up on this site' })
  const day = new Date().toISOString().slice(0, 10)
  const mine = drawn.get(user.id)
  const n = mine?.day === day ? mine.n : 0
  if (n >= AI_IMAGES_PER_DAY) throw createError({ statusCode: 429, message: `You can make ${AI_IMAGES_PER_DAY} pictures a day` })
  drawn.set(user.id, { day, n: n + 1 })
  const size = shape === 'square' ? '1024x1024' : '1536x1024'
  let b64: string | undefined
  try {
    const res = await openaiClient().images.generate({
      model: AI_IMAGE_MODEL(),
      prompt: `An illustration for an English lesson for school students: ${text}. Friendly, clear, no text or letters in the picture.`,
      size,
      quality: 'medium',
      output_format: 'webp',
      n: 1
    } as any)
    b64 = (res as any).data?.[0]?.b64_json
  } catch (e: any) {
    drawn.set(user.id, { day, n })
    console.warn('[media] AI picture failed:', e?.message ?? e)
    throw createError({ statusCode: 502, message: 'The AI could not draw that. Try other words.' })
  }
  if (!b64) throw createError({ statusCode: 502, message: 'The AI could not draw that. Try other words.' })
  const key = `courses/images/${user.id}/ai-${randomUUID()}.webp`
  await useS3Client().send(new PutObjectCommand({ Bucket: s3Bucket(), Key: key, Body: Buffer.from(b64, 'base64'), ContentType: 'image/webp', ACL: 'public-read' }))
  return { url: s3PublicUrl(key) }
}
