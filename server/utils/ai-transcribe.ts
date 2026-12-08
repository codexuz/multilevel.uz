import { randomUUID } from 'node:crypto'
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { AssemblyAI, type Transcript, type TranscriptWord } from 'assemblyai'
import { eq } from 'drizzle-orm'
import { parts } from '../database/schema'
import { sign } from './content'
import { s3Bucket, s3KeyFromUrl, s3PublicUrl, useS3Client } from './s3'

/**
 * Transcribes a Listening recording once (AssemblyAI, or ElevenLabs Scribe when AssemblyAI is not set
 * up or fails), turns the timed words and speaker turns into a WebVTT (.vtt) file, stores it in S3 and
 * saves its address on the part (`parts.transcriptRef`) or, for a section's full recording, on the
 * section (full-recording.ts). The review panel then follows the audio line by line, and `ai-explain`
 * can quote the transcript when writing answer explanations.
 */

const apiKey = () => process.env.ASSEMBLYAI_API_KEY || (useRuntimeConfig().assemblyaiApiKey as string | undefined) || ''
const elevenKey = () => process.env.ELEVENLABS_API_KEY || ''
const ELEVEN_MODEL = () => process.env.ELEVENLABS_MODEL || 'scribe_v2'

export const transcribeEnabled = () => !!apiKey() || !!elevenKey()

let client: AssemblyAI | null = null
let clientKey = ''
function assemblyClient(): AssemblyAI {
  const key = apiKey()
  if (!client || clientKey !== key) {
    client = new AssemblyAI({ apiKey: key })
    clientKey = key
  }
  return client
}

function vttTime(ms: number): string {
  const total = Math.max(0, Math.round(ms))
  const h = Math.floor(total / 3_600_000)
  const m = Math.floor((total % 3_600_000) / 60_000)
  const s = Math.floor((total % 60_000) / 1000)
  const milli = total % 1000
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(milli).padStart(3, '0')}`
}

const ABBREV_RE = /^(mr|mrs|ms|dr|prof|st|jr|sr|vs|etc)\.$|^[a-z]\.[a-z]\.$/i
const SENTENCE_END_RE = /[.?!]["')\]]*$/
const CLAUSE_END_RE = /[,;:—–-]["')\]]*$/

/** A timed line of a transcript, in milliseconds. */
export interface VttCue {
  start: number
  end: number
  text: string
}

type TimedWord = Pick<TranscriptWord, 'text' | 'start' | 'end'>

/** Splits a sequence of timed words (ms) into sentence-sized cues for readable follow-along playback. */
function wordsToCues(words: TimedWord[]): VttCue[] {
  const cues: VttCue[] = []
  let buf: TimedWord[] = []
  const flush = () => {
    if (!buf.length) return
    const text = buf.map(w => w.text.trim()).filter(Boolean).join(' ')
    if (text) cues.push({ start: buf[0]!.start, end: Math.max(buf[0]!.start + 200, buf[buf.length - 1]!.end), text })
    buf = []
  }
  for (const w of words) {
    if (!w.text?.trim()) continue
    buf.push(w)
    const token = w.text.trim()
    const endsSentence = SENTENCE_END_RE.test(token) && !ABBREV_RE.test(token)
    const endsLongClause = buf.length >= 22 && CLAUSE_END_RE.test(token)
    if ((endsSentence && buf.length >= 3) || endsLongClause || buf.length >= 32) {
      flush()
    }
  }
  flush()
  return cues
}

/** Timed cues (ms) as a WebVTT file. */
export function cuesToVtt(cues: VttCue[]): string {
  const blocks = cues.map((cue, idx) => `${idx + 1}\n${vttTime(cue.start)} --> ${vttTime(cue.end)}\n${cue.text}`)
  return `WEBVTT\n\n${blocks.join('\n\n')}\n`
}

/** An AssemblyAI transcript as timed cues (ms). */
function assemblyCues(transcript: Transcript): VttCue[] {
  const cues: VttCue[] = []
  if (transcript.utterances?.length) {
    for (const u of transcript.utterances) {
      if (u.words?.length) {
        cues.push(...wordsToCues(u.words))
      } else if (u.text?.trim()) {
        cues.push({ start: u.start, end: Math.max(u.start + 200, u.end), text: u.text.trim() })
      }
    }
  } else if (transcript.words?.length) {
    cues.push(...wordsToCues(transcript.words))
  } else if (transcript.text?.trim()) {
    const durationMs = Math.max(1000, Math.round((transcript.audio_duration ?? 60) * 1000))
    cues.push({ start: 0, end: durationMs, text: transcript.text.trim() })
  }
  return cues
}

/** Converts an AssemblyAI transcript into WebVTT content and the number of cues written. */
export function transcriptToVtt(transcript: Transcript): { vtt: string, cues: number } {
  const cues = assemblyCues(transcript)
  return { vtt: cuesToVtt(cues), cues: cues.length }
}

/** Reads the audio from our S3 bucket when stored there, or passes an external https URL to AssemblyAI. */
async function resolveAudioInput(audioRef: string): Promise<string | Buffer> {
  const key = s3KeyFromUrl(audioRef)
  if (key) {
    try {
      const obj = await useS3Client().send(new GetObjectCommand({ Bucket: s3Bucket(), Key: key }))
      if (obj.Body) return Buffer.from(await obj.Body.transformToByteArray())
    } catch (e) {
      if (!/^https:\/\//i.test(audioRef)) throw e
    }
  }
  if (!/^https?:\/\//i.test(audioRef)) {
    throw createError({ statusCode: 400, message: 'The recording address is not valid' })
  }
  return audioRef
}

interface ElevenWords { words?: { text?: string, type?: string, start?: number, end?: number }[] }

/** ElevenLabs Scribe: the recording's bytes, or its public address, to timed words (seconds → ms). */
async function elevenlabsWords(audio: string | Buffer): Promise<{ words: TimedWord[], durationMs: number }> {
  const form = new FormData()
  form.append('model_id', ELEVEN_MODEL())
  form.append('language_code', 'en')
  form.append('timestamps_granularity', 'word')
  form.append('tag_audio_events', 'false')
  if (typeof audio === 'string') form.append('cloud_storage_url', audio)
  else form.append('file', new Blob([new Uint8Array(audio)], { type: 'audio/mpeg' }), 'recording.mp3')
  const res = await $fetch<ElevenWords>('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST', headers: { 'xi-api-key': elevenKey() }, body: form, timeout: 900_000
  })
  const words = (res.words ?? [])
    .filter(w => (w.type ?? 'word') === 'word' && w.text?.trim() && w.start != null)
    .map(w => ({ text: w.text!.trim(), start: Math.round(w.start! * 1000), end: Math.round((w.end ?? w.start!) * 1000) }))
  return { words, durationMs: words.length ? words[words.length - 1]!.end : 0 }
}

/**
 * A recording as timed cues (ms): AssemblyAI when set up, otherwise (or when it fails) ElevenLabs.
 * Throws when neither is set up or the recording has no speech.
 */
export async function transcribeRecording(audioRef: string): Promise<{ cues: VttCue[], durationSeconds: number | null }> {
  if (!transcribeEnabled()) throw createError({ statusCode: 503, message: 'Transcription is not set up on this site' })
  const audio = await resolveAudioInput(audioRef.trim())
  let failure: unknown
  if (apiKey()) {
    try {
      const transcript = await assemblyClient().transcripts.transcribe({ audio, language_code: 'en', speaker_labels: true })
      if (transcript.status !== 'error' && transcript.text?.trim()) return { cues: assemblyCues(transcript), durationSeconds: transcript.audio_duration ?? null }
      failure = new Error(transcript.error || 'empty transcript')
    } catch (e) {
      failure = e
    }
    if (!elevenKey()) throw createError({ statusCode: 502, message: (failure as Error)?.message || 'The recording could not be transcribed. Please try again.' })
    console.warn('[ai-transcribe] AssemblyAI failed, trying ElevenLabs:', (failure as Error)?.message)
  }
  const { words, durationMs } = await elevenlabsWords(audio)
  if (!words.length) throw createError({ statusCode: 502, message: 'No speech was heard in the recording' })
  return { cues: wordsToCues(words), durationSeconds: Math.round(durationMs / 100) / 10 }
}

/** Stores a WebVTT file and returns its public address. */
export async function uploadVtt(vtt: string): Promise<string> {
  const key = `tests/assets/shared/${randomUUID()}.vtt`
  await useS3Client().send(new PutObjectCommand({
    Bucket: s3Bucket(),
    Key: key,
    Body: Buffer.from(vtt, 'utf-8'),
    ContentType: 'text/vtt; charset=utf-8',
    ACL: 'public-read'
  }))
  return s3PublicUrl(key)
}

export interface TranscribePartResult {
  transcriptRef: string
  transcriptUrl: string | null
  created: boolean
  cues: number
  durationSeconds: number | null
}

const running = new Map<string, Promise<TranscribePartResult>>()

/**
 * Transcribes a Listening part's audio with AssemblyAI, uploads the resulting `.vtt` file to S3,
 * and saves its URL in `parts.transcriptRef`. Concurrent requests for the same part share one job.
 */
export function transcribePart(partId: string, opts: { overwrite?: boolean } = {}): Promise<TranscribePartResult> {
  const cacheKey = `${partId}:${!!opts.overwrite}`
  const ongoing = running.get(cacheKey)
  if (ongoing) return ongoing

  const job = (async (): Promise<TranscribePartResult> => {
    const db = useDb()
    const [part] = await db.select().from(parts).where(eq(parts.id, partId)).limit(1)
    if (!part) throw createError({ statusCode: 404, message: 'Part not found' })
    if (part.skill !== 'LISTENING') throw createError({ statusCode: 400, message: 'Only Listening parts have a recording to transcribe' })
    if (!part.audioRef?.trim()) throw createError({ statusCode: 409, message: 'This part has no recording to transcribe' })

    if (part.transcriptRef?.trim() && !opts.overwrite) {
      return {
        transcriptRef: part.transcriptRef,
        transcriptUrl: sign(part.transcriptRef),
        created: false,
        cues: 0,
        durationSeconds: null
      }
    }

    const { cues: lines, durationSeconds } = await transcribeRecording(part.audioRef)
    const cues = lines.length
    const publicUrl = await uploadVtt(cuesToVtt(lines))
    await db.update(parts).set({
      transcriptRef: publicUrl,
      updatedAt: new Date()
    }).where(eq(parts.id, partId))

    console.info(`[ai-transcribe] part ${partId}: ${cues} cues, ${durationSeconds ?? 0}s -> ${publicUrl}`)
    return {
      transcriptRef: publicUrl,
      transcriptUrl: sign(publicUrl),
      created: true,
      cues,
      durationSeconds
    }
  })().finally(() => running.delete(cacheKey))

  running.set(cacheKey, job)
  return job
}

/**
 * A dictation's recording (an uploaded audio or video file) cut into sentence-sized timed segments,
 * in seconds, with the words heard: a draft the teacher corrects.
 */
export async function transcribeToSegments(ref: string) {
  const { cues } = await transcribeRecording(ref)
  return cues.map(c => ({ start: Math.round(c.start / 100) / 10, end: Math.round(c.end / 100) / 10, text: c.text }))
}
