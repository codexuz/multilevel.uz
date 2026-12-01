import { HeadObjectCommand } from '@aws-sdk/client-s3'

export type AudioStatus = 'PLAYABLE' | 'PARTIAL' | 'MISSING' | 'NONE'

export interface ListeningAudioSummary {
  audioStatus: AudioStatus
  audioPlayable: boolean
  audioPlayableParts: number
  audioTotalParts: number
  sectionAudioPlayable: boolean
}

const AUDIO_EXT_RE = /\.(?:mp3|m4a|wav|ogg|oga|opus|webm|aac|flac|mp4)(?:$|[?#])/i
const OK_TTL_MS = 30 * 60 * 1000
const FAIL_TTL_MS = 5 * 60 * 1000
const MAX_CACHE = 4000
const PROBE_TIMEOUT_MS = 3500

const cache = new Map<string, { ok: boolean, at: number }>()
const inflight = new Map<string, Promise<boolean>>()

/** True when an HTTP/S3 Content-Type (and URL fallback) represents browser-playable audio media. */
export function isPlayableAudioContentType(contentType: string | null | undefined, url: string): boolean {
  const mime = (contentType ?? '').split(';')[0]!.trim().toLowerCase()
  if (mime.startsWith('audio/')) return true
  if (mime === 'video/mp4' || mime === 'video/webm' || mime === 'application/ogg') return true
  // Reject HTML error pages / JSON / plain text masquerading as 200 OK.
  if (mime.startsWith('text/') || mime.includes('html') || mime.includes('json') || mime.includes('xml')) return false
  // Many S3/CDN uploads store mp3/m4a as application/octet-stream or omit Content-Type.
  if (!mime || mime === 'application/octet-stream' || mime === 'binary/octet-stream') {
    return AUDIO_EXT_RE.test(url)
  }
  return false
}

/** Computes test-level Listening audio availability from section + part playability flags. */
export function computeListeningAudioStatus(
  hasListeningSection: boolean,
  sectionAudioRef: string | null | undefined,
  partAudioRefs: Array<string | null | undefined>,
  playable: ReadonlyMap<string, boolean>
): ListeningAudioSummary {
  const totalParts = partAudioRefs.length
  if (!hasListeningSection || totalParts === 0) {
    return {
      audioStatus: 'NONE',
      audioPlayable: false,
      audioPlayableParts: 0,
      audioTotalParts: 0,
      sectionAudioPlayable: false
    }
  }
  const sectionUrl = (sectionAudioRef ?? '').trim()
  const sectionAudioPlayable = !!sectionUrl && playable.get(sectionUrl) === true
  let playableParts = 0
  for (const ref of partAudioRefs) {
    const u = (ref ?? '').trim()
    if (u && playable.get(u) === true) playableParts++
  }

  if (sectionAudioPlayable || playableParts === totalParts) {
    return {
      audioStatus: 'PLAYABLE',
      audioPlayable: true,
      audioPlayableParts: sectionAudioPlayable ? totalParts : playableParts,
      audioTotalParts: totalParts,
      sectionAudioPlayable
    }
  }
  if (playableParts > 0) {
    return {
      audioStatus: 'PARTIAL',
      audioPlayable: false,
      audioPlayableParts: playableParts,
      audioTotalParts: totalParts,
      sectionAudioPlayable: false
    }
  }
  return {
    audioStatus: 'MISSING',
    audioPlayable: false,
    audioPlayableParts: 0,
    audioTotalParts: totalParts,
    sectionAudioPlayable: false
  }
}

function cacheSet(url: string, ok: boolean) {
  if (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value
    if (oldest) cache.delete(oldest)
  }
  cache.set(url, { ok, at: Date.now() })
}

/** Clears cached playability result (call when a section or part updates its audioRef). */
export function invalidateAudioHealth(url?: string | null) {
  const clean = (url ?? '').trim()
  if (clean) cache.delete(clean)
}

async function probeAudioUrl(url: string): Promise<boolean> {
  const clean = url.trim()
  if (!clean) return false

  // Fast path: object in our own S3 bucket -> HeadObject (zero egress, verifies existence & length).
  const key = s3KeyFromUrl(clean)
  if (key) {
    try {
      const head = await useS3Client().send(new HeadObjectCommand({ Bucket: s3Bucket(), Key: key }))
      if (head.ContentLength != null && head.ContentLength <= 0) return false
      return isPlayableAudioContentType(head.ContentType, clean)
    } catch {
      return false
    }
  }

  // External HTTP(S) URL: HEAD with fallback to 1-byte Range GET on 405/501.
  let parsed: URL
  try {
    parsed = new URL(clean)
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false

  const tryFetch = async (method: 'HEAD' | 'GET') => {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS)
    try {
      return await fetch(clean, {
        method,
        redirect: 'follow',
        signal: ctrl.signal,
        headers: method === 'GET' ? { Range: 'bytes=0-0' } : undefined
      })
    } finally {
      clearTimeout(timer)
    }
  }

  try {
    let res = await tryFetch('HEAD')
    if (res.status === 405 || res.status === 501 || res.status === 403) {
      res = await tryFetch('GET')
      res.body?.cancel().catch(() => {})
    }
    if (!res.ok) return false
    const len = res.headers.get('content-length')
    if (len !== null && Number(len) === 0) return false
    return isPlayableAudioContentType(res.headers.get('content-type'), clean)
  } catch {
    return false
  }
}

/** Checks if a single audio URL exists and returns playable audio media (cached with TTL + deduplicated). */
export function checkAudioPlayable(url: string | null | undefined): Promise<boolean> {
  const clean = (url ?? '').trim()
  if (!clean) return Promise.resolve(false)

  const hit = cache.get(clean)
  if (hit) {
    const ttl = hit.ok ? OK_TTL_MS : FAIL_TTL_MS
    if (Date.now() - hit.at < ttl) return Promise.resolve(hit.ok)
  }

  const pending = inflight.get(clean)
  if (pending) return pending

  const job = probeAudioUrl(clean)
    .then((ok) => {
      cacheSet(clean, ok)
      return ok
    })
    .catch(() => {
      cacheSet(clean, false)
      return false
    })
    .finally(() => {
      inflight.delete(clean)
    })

  inflight.set(clean, job)
  return job
}

/** Checks a batch of audio URLs with bounded concurrency and returns a URL -> playable map. */
export async function checkAudioUrls(urls: Array<string | null | undefined>, concurrency = 8): Promise<Map<string, boolean>> {
  const unique = [...new Set(urls.map(u => (u ?? '').trim()).filter(Boolean))]
  const result = new Map<string, boolean>()
  if (!unique.length) return result

  let cursor = 0
  const workers = Array.from({ length: Math.min(concurrency, unique.length) }, async () => {
    while (cursor < unique.length) {
      const url = unique[cursor++]!
      result.set(url, await checkAudioPlayable(url))
    }
  })
  await Promise.all(workers)
  return result
}
