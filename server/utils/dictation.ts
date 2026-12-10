import { and, avg, count, countDistinct, desc, eq, max, sql } from 'drizzle-orm'
import { dictationAttempts, dictations, users } from '../database/schema'
import { CEFR_LEVELS, DESCRIPTION_MAX, TITLE_MAX, normalizeVisibility } from '../../shared/utils/authoring'
import {
  DICTATION_MAX_SEGMENTS, DICTATION_SEGMENT_MAX, HEADING_MAX, SPEAKER_MAX, dictationItemCount, dictationPlainText, dictationReady, dictationTextFor, gapAnswers, gapId,
  gapIsRight, gapTokens, normalizeDictationMode, normalizeDictationPlayback, normalizeDictationSource, type DictationSegment
} from '../../shared/utils/dictation'
import { prepareForDiff, sameWord } from '../../shared/utils/answer-match'
import { diffDictationWords } from '../../shared/utils/lms'
import { normalizeKahootTheme } from '../../shared/utils/kahoot-themes'

/**
 * Dictations (shared/utils/dictation.ts): made by teachers in the library, played on Discover.
 * Who may open one is as for decks: its author and admins, every signed-in user once it is PUBLIC,
 * and the students of the groups it is set to as homework. Until a segment is checked, what it says stays on the server, unless the computer's voice
 * has to read it out.
 */

type Viewer = { id: string, role: string }
const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)
type Row = typeof dictations.$inferSelect

async function dictationRow(id: string) {
  if (!isUuid(id)) return null
  const [row] = await useDb().select().from(dictations).where(eq(dictations.id, id)).limit(1)
  return row ?? null
}

const mayEdit = (user: Viewer, row: Row) => user.role === 'admin' || row.authorId === user.id

/** One the teacher may change: theirs (or any, for admins). */
export async function editableDictation(user: Viewer, id: string) {
  const row = await dictationRow(id)
  if (!row || !mayEdit(user, row)) throw createError({ statusCode: 404, message: 'Dictation not found' })
  return row
}

const cleanUrl = (v: unknown) => {
  const s = String(v ?? '').trim()
  return /^https?:\/\/\S+$/i.test(s) && s.length <= 1000 ? s : null
}
const time = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? Math.round(Math.min(n, 6 * 3600) * 10) / 10 : 0
}

function cleanSegments(v: unknown): DictationSegment[] {
  if (!Array.isArray(v)) return []
  const seen = new Set<string>()
  const out: DictationSegment[] = []
  for (const raw of v.slice(0, DICTATION_MAX_SEGMENTS)) {
    const s = (raw ?? {}) as Record<string, unknown>
    let id = String(s.id ?? '')
    if (!/^[\w-]{1,40}$/.test(id) || seen.has(id)) id = `s${out.length}${Math.random().toString(36).slice(2, 7)}`
    seen.add(id)
    const start = time(s.start)
    const speaker = String(s.speaker ?? '').replace(/\s+/g, ' ').trim().slice(0, SPEAKER_MAX)
    const heading = String(s.heading ?? '').replace(/\s+/g, ' ').trim().slice(0, HEADING_MAX)
    out.push({
      id,
      start,
      end: Math.max(start, time(s.end)),
      text: String(s.text ?? '').replace(/\s+/g, ' ').trim().slice(0, DICTATION_SEGMENT_MAX),
      ...(speaker ? { speaker } : {}),
      ...(heading ? { heading } : {})
    })
  }
  return out
}

/** The fields a teacher may set, checked; only those given. */
function cleanPatch(body: Record<string, unknown>) {
  const patch: Partial<typeof dictations.$inferInsert> = {}
  if ('title' in body) {
    const title = String(body.title ?? '').trim().slice(0, TITLE_MAX)
    if (!title) throw createError({ statusCode: 400, message: 'Give it a title' })
    patch.title = title
  }
  if ('description' in body) patch.description = String(body.description ?? '').trim().slice(0, DESCRIPTION_MAX) || null
  if ('level' in body) patch.level = CEFR_LEVELS.includes(body.level as never) ? String(body.level) : 'B1'
  if ('category' in body) patch.category = String(body.category ?? '').trim().slice(0, 40) || null
  if ('visibility' in body) patch.visibility = normalizeVisibility(body.visibility)
  if ('theme' in body) patch.theme = normalizeKahootTheme(String(body.theme ?? ''))
  if ('coverUrl' in body) patch.coverUrl = cleanUrl(body.coverUrl)
  if ('mode' in body) patch.mode = normalizeDictationMode(body.mode)
  if ('source' in body) patch.source = normalizeDictationSource(body.source)
  if ('playback' in body) patch.playback = normalizeDictationPlayback(body.playback)
  if ('mediaUrl' in body) patch.mediaUrl = cleanUrl(body.mediaUrl)
  if ('youtubeUrl' in body) patch.youtubeUrl = cleanUrl(body.youtubeUrl)
  if ('audioOnly' in body) patch.audioOnly = body.audioOnly === true
  if ('ttsLang' in body) patch.ttsLang = /^[a-z]{2}(-[A-Z]{2})?$/.test(String(body.ttsLang)) ? String(body.ttsLang) : 'en-GB'
  if ('maxPlays' in body) {
    const n = Math.round(Number(body.maxPlays))
    patch.maxPlays = Number.isFinite(n) ? Math.max(0, Math.min(20, n)) : 3
  }
  if ('segments' in body) patch.segments = cleanSegments(body.segments)
  return patch
}

export async function createDictation(user: Viewer, body: Record<string, unknown>) {
  const patch = cleanPatch({ title: body.title, level: body.level ?? 'B1', visibility: body.visibility, mode: body.mode })
  const [row] = await useDb().insert(dictations).values({ ...patch, title: patch.title!, authorId: user.id }).returning({ id: dictations.id })
  return row!
}

export async function updateDictation(user: Viewer, id: string, body: Record<string, unknown>) {
  const row = await editableDictation(user, id)
  const patch = cleanPatch(body)
  if (!Object.keys(patch).length) return teacherDictation(user, row.id)
  await useDb().update(dictations).set(patch).where(eq(dictations.id, row.id))
  return teacherDictation(user, row.id)
}

export async function deleteDictation(user: Viewer, id: string) {
  const row = await editableDictation(user, id)
  await useDb().delete(dictations).where(eq(dictations.id, row.id))
  return { ok: true }
}

/** Everything the studio edits, with how it has been played. */
export async function teacherDictation(user: Viewer, id: string) {
  const row = await editableDictation(user, id)
  const [stats] = await useDb().select({
    attempts: count(), learners: countDistinct(dictationAttempts.userId), average: avg(dictationAttempts.percent)
  }).from(dictationAttempts).where(eq(dictationAttempts.dictationId, row.id))
  return {
    ...row,
    ready: dictationReady(normalizeDictationMode(row.mode), row.segments),
    items: dictationItemCount(normalizeDictationMode(row.mode), row.segments),
    stats: { attempts: stats?.attempts ?? 0, learners: stats?.learners ?? 0, average: stats?.average == null ? null : Math.round(Number(stats.average)) }
  }
}

/** A teacher's dictations, for the library. */
export async function teacherDictations(userId: string) {
  return useDb().select({
    id: dictations.id, title: dictations.title, description: dictations.description, level: dictations.level, category: dictations.category,
    visibility: dictations.visibility, theme: dictations.theme, coverUrl: dictations.coverUrl, plays: dictations.playsCount,
    updatedAt: dictations.updatedAt, mode: dictations.mode, segments: dictations.segments
  }).from(dictations).where(eq(dictations.authorId, userId)).orderBy(desc(dictations.updatedAt)).limit(500)
}

/** The public ones, for Discover. */
export async function publicDictations() {
  const rows = await useDb().select({ d: dictations, author: users.name }).from(dictations)
    .leftJoin(users, eq(users.id, dictations.authorId))
    .where(eq(dictations.visibility, 'PUBLIC'))
    .orderBy(desc(dictations.playsCount), desc(dictations.updatedAt))
    .limit(200)
  return rows.filter(r => dictationReady(normalizeDictationMode(r.d.mode), r.d.segments))
}

/** One a viewer may play: theirs, a public one, or one set as homework to a group they are in or teach. */
async function viewable(viewer: Viewer, id: string) {
  const row = await dictationRow(id)
  if (!row || !(await mayViewContent(viewer, 'DICTATION', { id: row.id, ownerId: row.authorId, visibility: row.visibility }))) {
    throw createError({ statusCode: 404, message: 'Dictation not found' })
  }
  return row
}

/** A segment as the learner gets it: its times, who speaks, and for GAPS the script with the blanks taken out. */
function playerSegment(row: Row, seg: DictationSegment) {
  const mode = normalizeDictationMode(row.mode)
  const speak = row.source === 'TTS' ? dictationPlainText(seg.text) : null
  const base = { id: seg.id, start: seg.start, end: seg.end, speaker: seg.speaker ?? null, heading: seg.heading ?? null, speak }
  if (mode === 'FULL') return { ...base, parts: null }
  let n = 0
  const parts: Array<{ t: 'text', s: string } | { t: 'gap', id: string, words: number }> = []
  for (const tok of gapTokens(seg.text)) {
    if (tok.t === 'gap') {
      parts.push({ t: 'gap', id: gapId(seg.id, n++), words: Math.max(1, ...gapAnswers(tok.s).map(a => a.split(' ').length)) })
    } else {
      const last = parts.at(-1)
      if (last?.t === 'text') last.s += tok.s
      else parts.push({ t: 'text', s: tok.s })
    }
  }
  return { ...base, parts }
}

/** A dictation to play, for whoever may open it; with their best mark so far. */
export async function dictationForPlayer(viewer: Viewer, id: string) {
  const row = await viewable(viewer, id)
  const mode = normalizeDictationMode(row.mode)
  const [[author], [mine]] = await Promise.all([
    useDb().select({ name: users.name }).from(users).where(eq(users.id, row.authorId)).limit(1),
    useDb().select({ best: max(dictationAttempts.percent), n: count() }).from(dictationAttempts)
      .where(and(eq(dictationAttempts.dictationId, row.id), eq(dictationAttempts.userId, viewer.id)))
  ])
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    level: row.level,
    category: row.category,
    visibility: row.visibility,
    theme: row.theme,
    coverUrl: row.coverUrl,
    mode,
    source: normalizeDictationSource(row.source),
    playback: normalizeDictationPlayback(row.playback),
    mediaUrl: row.source === 'FILE' ? row.mediaUrl : null,
    youtubeUrl: row.source === 'YOUTUBE' ? row.youtubeUrl : null,
    audioOnly: row.audioOnly,
    ttsLang: row.ttsLang,
    maxPlays: row.maxPlays,
    author: author?.name ?? null,
    editable: mayEdit(viewer, row),
    ready: dictationReady(mode, row.segments),
    items: dictationItemCount(mode, row.segments),
    best: mine?.best ?? null,
    attempts: mine?.n ?? 0,
    // Played through, every line of the script is shown (those with no blank too); segment by segment, only those with something to write.
    segments: row.segments
      .filter(s => s.text.trim() && (mode === 'FULL' || row.playback === 'WHOLE' || gapTokens(s.text).some(k => k.t === 'gap')))
      .map(s => playerSegment(row, s))
  }
}

/** The mark of a whole dictation: each segment (FULL) or blank (GAPS), and the right answers. */
export function markDictation(mode: 'FULL' | 'GAPS', segments: readonly DictationSegment[], answers: Record<string, unknown>) {
  const given = (k: string) => String(answers[k] ?? '').replace(/\s+/g, ' ').trim().slice(0, 2000)
  if (mode === 'FULL') {
    const out: Record<string, { expected: string, given: string, diff: ReturnType<typeof diffDictationWords>, accuracy: number, exact: boolean }> = {}
    let sum = 0
    const list = segments.filter(s => s.text.trim())
    for (const seg of list) {
      const typed = given(seg.id)
      const expected = dictationTextFor(seg.text, typed)
      const diff = diffDictationWords(prepareForDiff(expected), prepareForDiff(typed), sameWord)
      const total = diff.filter(d => d.status !== 'extra').length
      const matched = diff.filter(d => d.status === 'match').length
      const extra = diff.filter(d => d.status === 'extra').length
      const exact = !!typed && matched === total && !extra
      const accuracy = exact ? 1 : total ? Math.max(0, (matched - extra * 0.5) / total) : 0
      out[seg.id] = { expected, given: typed, diff, accuracy: Math.round(accuracy * 100) / 100, exact }
      sum += accuracy
    }
    return { percent: list.length ? Math.round((sum / list.length) * 100) : 0, segments: out, gaps: null }
  }
  const gaps: Record<string, { given: string, answer: string, right: boolean }> = {}
  let right = 0
  let total = 0
  for (const seg of segments) {
    let n = 0
    for (const tok of gapTokens(seg.text)) {
      if (tok.t !== 'gap') continue
      const id = gapId(seg.id, n++)
      const typed = given(id)
      const ok = gapIsRight(typed, tok.s)
      gaps[id] = { given: typed, answer: gapAnswers(tok.s)[0] ?? '', right: ok }
      total++
      if (ok) right++
    }
  }
  return { percent: total ? Math.round((right / total) * 100) : 0, segments: null, gaps, right, total }
}

/** A finished go: marked here, kept, and the script shown (every segment's full text). */
export async function checkDictation(viewer: Viewer, id: string, answers: unknown) {
  const row = await viewable(viewer, id)
  const mode = normalizeDictationMode(row.mode)
  if (!dictationReady(mode, row.segments)) throw createError({ statusCode: 400, message: 'This dictation is not ready yet' })
  const typed = answers && typeof answers === 'object' && !Array.isArray(answers) ? answers as Record<string, unknown> : {}
  const result = markDictation(mode, row.segments, typed)
  const db = useDb()
  await db.insert(dictationAttempts).values({ userId: viewer.id, dictationId: row.id, percent: result.percent })
  await db.update(dictations).set({ playsCount: sql`${dictations.playsCount} + 1` }).where(eq(dictations.id, row.id))
  let xp = 0
  if (result.percent > 0) {
    const day = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10)
    xp = await awardXpQuietly(viewer.id, 'quiz', Math.max(5, Math.round(result.percent / 100 * XP.quiz)), `dictation:${row.id}:${viewer.id}:${day}`)
  }
  const [mine] = await db.select({ best: max(dictationAttempts.percent) }).from(dictationAttempts)
    .where(and(eq(dictationAttempts.dictationId, row.id), eq(dictationAttempts.userId, viewer.id)))
  return {
    ...result,
    best: mine?.best ?? result.percent,
    xp,
    script: row.segments.filter(s => s.text.trim()).map(s => ({ id: s.id, text: dictationPlainText(s.text) }))
  }
}
