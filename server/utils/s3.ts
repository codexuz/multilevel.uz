import type { H3Event } from 'h3'
import { DeleteObjectsCommand, GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

let client: S3Client | null = null

// Prefer plain process.env (set at container runtime) and fall back to
// build-time runtimeConfig — matches how useDb()/jwt read their secrets.
export function useS3Client(): S3Client {
  if (client) return client
  const cfg = useRuntimeConfig()
  client = new S3Client({
    region: process.env.S3_REGION || cfg.s3Region || 'us-east-1',
    endpoint: process.env.S3_ENDPOINT || cfg.s3Endpoint || undefined,
    // Path-style is required by most S3-compatible providers (MinIO, R2, etc.)
    forcePathStyle: true,
    credentials: {
      accessKeyId: (process.env.S3_ACCESS_KEY_ID || cfg.s3AccessKeyId) as string,
      secretAccessKey: (process.env.S3_SECRET_ACCESS_KEY || cfg.s3SecretAccessKey) as string
    }
  })
  return client
}

export function s3Bucket(): string {
  return (process.env.S3_BUCKET || useRuntimeConfig().s3Bucket) as string
}

function s3PublicBase(): string {
  return (process.env.S3_PUBLIC_URL || useRuntimeConfig().public.s3PublicUrl as string || '').replace(/\/$/, '')
}

/** Public URL an uploaded object is served from. */
export function s3PublicUrl(key: string): string {
  return `${s3PublicBase()}/${key}`
}

/**
 * Inverse of s3PublicUrl: returns the object key when `url` points at our
 * bucket, or null for external URLs (YouTube, third-party CDNs, …).
 */
export function s3KeyFromUrl(url: string): string | null {
  const base = s3PublicBase()
  if (!base || !url.startsWith(`${base}/`)) return null
  return decodeURIComponent(url.slice(base.length + 1).split('?')[0]!)
}

/** Short-lived signed GET URL for a private object (default 5 min). */
export function presignGetObject(key: string, expiresIn = 300): Promise<string> {
  return getSignedUrl(useS3Client(), new GetObjectCommand({ Bucket: s3Bucket(), Key: key }), { expiresIn })
}

function contentDisposition(fileName: string): string {
  const clean = fileName.replace(/[\r\n"/\\]+/g, '_').trim() || 'attachment'
  const ascii = clean.replace(/[^\x20-\x7E]+/g, '_')
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(clean)}`
}

/** Streams an S3 object as an attachment download after verifying its key prefix. */
export async function streamS3Download(event: H3Event, url: string, fileName: string, allowedPrefix: string) {
  const key = s3KeyFromUrl(url)
  if (!key || !key.startsWith(allowedPrefix)) {
    throw createError({ statusCode: 404, message: 'File not found' })
  }

  let obj
  try {
    obj = await useS3Client().send(new GetObjectCommand({ Bucket: s3Bucket(), Key: key }))
  } catch (err: any) {
    if (err?.$metadata?.httpStatusCode === 404 || err?.name === 'NoSuchKey') {
      throw createError({ statusCode: 404, message: 'File not found in storage' })
    }
    throw err
  }
  if (!obj.Body) throw createError({ statusCode: 404, message: 'File is empty' })

  setHeader(event, 'Content-Type', obj.ContentType || 'application/octet-stream')
  setHeader(event, 'Content-Disposition', contentDisposition(fileName || 'attachment'))
  setHeader(event, 'X-Content-Type-Options', 'nosniff')
  setHeader(event, 'Cache-Control', 'private, max-age=300')
  if (obj.ContentLength != null) setHeader(event, 'Content-Length', obj.ContentLength)

  return sendStream(event, obj.Body.transformToWebStream())
}

/** Deletes up to N S3 object keys in batches of 1000 (best-effort; skips if bucket not configured). */
export async function deleteS3Objects(keys: string[]): Promise<number> {
  const unique = [...new Set(keys.filter(Boolean))]
  const bucket = s3Bucket()
  if (!unique.length || !bucket) return 0
  const client = useS3Client()
  let deleted = 0
  for (let i = 0; i < unique.length; i += 1000) {
    const chunk = unique.slice(i, i + 1000)
    try {
      await client.send(new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: chunk.map(Key => ({ Key })), Quiet: true }
      }))
      deleted += chunk.length
    } catch (e) {
      console.warn('[s3] batch delete failed:', e)
    }
  }
  return deleted
}
