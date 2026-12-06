import { randomBytes } from 'node:crypto'
import { and, eq, gt, isNull, ne } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { aiReviews, classGroups, speakingMockResponses, speakingMocks, speakingParts, users } from '../database/schema'
import { speakingAiEnabled, speakingPartsOf } from './ai-speaking'
import { aiReviewView, startWritingReview } from './ai-writing'
import { tashkentDayStart } from './words'

/**
 * Speaking mock exams (Teacher panel): a Multilevel teacher runs a test's Speaking for a candidate in
 * the room, on the teacher's own device, and the answers are kept under the name the teacher typed.
 *
 * Who may run them: admins; and teachers who teach Multilevel: their exam is Multilevel, or they have
 * not chosen one and their classes are not all IELTS.
 */
export async function teachesMultilevel(user: { id: string, role: string }) {
  if (user.role === 'admin') return true
  const db = useDb()
  const [me] = await db.select({ exam: users.exam }).from(users).where(eq(users.id, user.id)).limit(1)
  if (me?.exam === 'MULTILEVEL') return true
  if (me?.exam === 'IELTS') return false
  const classes = await db.select({ exam: classGroups.exam }).from(classGroups).where(eq(classGroups.teacherId, user.id))
  return !classes.length || classes.some(c => c.exam === 'MULTILEVEL')
}

export async function requireMockTeacher(event: H3Event) {
  const user = await requireTeacher(event)
  if (!(await teachesMultilevel(user))) throw createError({ statusCode: 403, message: 'Speaking mock exams are for Multilevel teachers' })
  return user
}

/** A mock of this teacher's (an admin may open any). */
export async function loadOwnMock(user: { id: string, role: string }, id: string | undefined) {
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 404, message: 'Mock exam not found' })
  const where = user.role === 'admin' ? eq(speakingMocks.id, id) : and(eq(speakingMocks.id, id), eq(speakingMocks.teacherId, user.id))
  const [mock] = await useDb().select().from(speakingMocks).where(where).limit(1)
  if (!mock) throw createError({ statusCode: 404, message: 'Mock exam not found' })
  return mock
}

/**
 * A test's Multilevel Speaking, for a mock: the test must be one the teacher may use (published, or
 * their own) and open to them (a premium test needs Premium or to have been opened), with a Speaking
 * section of Multilevel parts.
 */
export async function mockSpeakingOf(user: { id: string, role: string }, testId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(testId)) throw createError({ statusCode: 404, message: 'Test not found' })
  const test = await loadTest({ id: testId })
  if (test.status !== 'PUBLISHED' && test.teacherId !== user.id && user.role !== 'admin') throw createError({ statusCode: 404, message: 'Test not found' })
  await assertCanViewTest(user, test)
  if (test.access === 'PREMIUM' && !(await canOpenTest(user, test, (await accessOf(user)).premium))) {
    paymentRequired('PREMIUM_REQUIRED', 'This is a premium test: open it with a pack or with credits')
  }
  const section = test.sections.find((s: any) => s.skill === 'SPEAKING')
  const parts = (section?.items ?? []).filter((i: any) => i.speakingPart).map((i: any) => i.speakingPart)
  if (!parts.length) throw createError({ statusCode: 400, message: 'This test has no Speaking' })
  if (examOfSection(section) !== 'MULTILEVEL') throw createError({ statusCode: 400, message: 'Speaking mock exams use Multilevel tests' })
  return { test, section, parts }
}

/**
 * A started mock's test Speaking, without the access checks of starting one (those were made then):
 * an answer recorded must be kept whatever has changed since. Null when the test is gone.
 */
export async function mockPartsOf(testId: string | null) {
  if (!testId) return null
  const test = await loadTest({ id: testId }).catch(() => null)
  const section = test?.sections.find((s: any) => s.skill === 'SPEAKING')
  if (!section) return null
  return { section, parts: (section.items ?? []).filter((i: any) => i.speakingPart).map((i: any) => i.speakingPart) as any[] }
}

/** Whether every turn of the mock has its answer (with the test gone: whether there is any). */
export async function mockComplete(mock: { id: string, testId: string | null }) {
  const rows = await useDb().select({ partId: speakingMockResponses.partId, position: speakingMockResponses.position })
    .from(speakingMockResponses).where(eq(speakingMockResponses.mockId, mock.id))
  const found = await mockPartsOf(mock.testId)
  if (!found) return rows.length > 0
  const have = new Set(rows.map(r => `${r.partId}:${r.position}`))
  return [...mockTurns(found.parts)].every(k => have.has(k))
}

/** The turns of a test's Speaking (partId:position), each of which takes one recording. */
export const mockTurns = (parts: any[]) => new Set(speakingSteps(parts).map(s => `${s.partId}:${s.position}`))

/** A typed name, tidied: one line, single spaces, up to 80 characters. */
export function cleanCandidateName(raw: unknown) {
  if (typeof raw !== 'string') return null
  const name = raw.replace(/\s+/g, ' ').trim().slice(0, 80)
  return name.length >= 2 ? name : null
}

export function mockPaging(query: Record<string, unknown>) {
  const page = Math.max(1, Math.floor(Number(query.page) || 1))
  const limit = Math.min(50, Math.max(1, Math.floor(Number(query.limit) || 20)))
  return { page, limit, offset: (page - 1) * limit }
}

// ─── The AI examiner's marking, as a suggestion for the teacher ───

/**
 * How many mock exams a teacher may have marked by the AI in a day (Tashkent), 40 by default: the
 * reviews are free (they do not use the teacher's own AI checks), so this keeps their cost bounded.
 */
const AI_LIMIT = () => Math.max(0, Number(process.env.AI_MOCK_MARKS_PER_DAY ?? 40) || 0)

/** AI markings of mock exams left today for this teacher; null: no limit (admins). */
export async function mockAiLeft(user: { id: string, role: string }) {
  if (user.role === 'admin') return null
  const rows = await useDb().select({ id: aiReviews.id }).from(aiReviews)
    .where(and(eq(aiReviews.userId, user.id), eq(aiReviews.skill, 'SPEAKING'), eq(aiReviews.free, true), isNull(aiReviews.attemptId),
      ne(aiReviews.status, 'FAILED'), gt(aiReviews.createdAt, tashkentDayStart())))
  return Math.max(0, AI_LIMIT() - rows.length)
}

/** The mock's answers as the AI examiner hears them: parts in exam order, each answer with its question and time. */
export async function mockAiParts(mockId: string) {
  const rows = await useDb().select({ r: speakingMockResponses, p: speakingParts }).from(speakingMockResponses)
    .innerJoin(speakingParts, eq(speakingParts.id, speakingMockResponses.partId)).where(eq(speakingMockResponses.mockId, mockId))
  return speakingPartsOf(rows.map(({ r, p }) => ({ part: p, position: r.position, audioRef: r.audioRef, durationSeconds: r.durationSeconds })))
}

/** Where the AI's marking stands: none asked, being written, done (its score) or failed (why). */
export async function mockAiState(mock: { aiReviewId: string | null }) {
  if (!mock.aiReviewId) return null
  const v = await aiReviewView(mock.aiReviewId)
  return v ? { id: v.id, status: v.status as 'PENDING' | 'DONE' | 'FAILED', score: v.score, cefrLevel: v.cefrLevel, error: v.error } : null
}

/**
 * Asks the AI examiner to mark a finished mock exam (in the background; the page polls). Refused
 * when AI is off, when it is marked already or being marked, or past today's limit.
 */
export async function startMockAi(user: { id: string, role: string }, mock: typeof speakingMocks.$inferSelect, locale: string | null) {
  if (!speakingAiEnabled()) throw createError({ statusCode: 503, message: 'AI marking is not set up on this server' })
  if (mock.status !== 'DONE') throw createError({ statusCode: 409, message: 'Finish the exam first' })
  const current = await mockAiState(mock)
  if (current && current.status !== 'FAILED') throw createError({ statusCode: 409, message: 'The AI has marked this exam already' })
  const left = await mockAiLeft(user)
  if (left === 0) throw createError({ statusCode: 429, message: `You have used today's ${AI_LIMIT()} AI markings of mock exams. More tomorrow.`, data: { code: 'AI_LIMIT' } })
  const parts = await mockAiParts(mock.id)
  if (!parts.length) throw createError({ statusCode: 400, message: 'There are no answers to mark' })
  // Owned by the teacher, free (not their own AI checks) and with no Telegram message to them.
  const id = await startWritingReview(user, { testId: mock.testId, tasks: parts, skill: 'SPEAKING', ownerId: mock.teacherId, free: true, notify: false, locale })
  await useDb().update(speakingMocks).set({ aiReviewId: id }).where(eq(speakingMocks.id, mock.id))
  return mockAiState({ aiReviewId: id })
}

// ─── The candidate's link ───

export const newShareToken = () => randomBytes(18).toString('base64url')
