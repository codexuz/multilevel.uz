import { and, eq } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { classGroups, speakingMocks, users } from '../database/schema'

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
