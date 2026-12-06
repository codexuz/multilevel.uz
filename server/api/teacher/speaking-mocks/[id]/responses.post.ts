import { speakingMockResponses, speakingMocks } from '../../../../database/schema'
import { eq } from 'drizzle-orm'

// Keeps one answer as soon as it is recorded: { partId, position, audioRef, durationSeconds }. The
// recording must be one of the test's turns and the teacher's own upload; recording a turn again
// replaces it.
export default defineEventHandler(async (event) => {
  const user = await requireMockTeacher(event)
  const mock = await loadOwnMock(user, getRouterParam(event, 'id'))
  if (mock.status === 'DONE') throw createError({ statusCode: 409, message: 'This mock exam is finished' })
  if (!mock.testId) throw createError({ statusCode: 409, message: 'The test of this mock exam was deleted' })
  const body = (await readBody(event)) ?? {}
  const { parts } = await mockSpeakingOf(user, mock.testId)
  const position = Math.max(0, Math.floor(Number(body.position) || 0))
  const partId = String(body.partId ?? '')
  if (!mockTurns(parts).has(`${partId}:${position}`)) throw createError({ statusCode: 400, message: 'Not a turn of this test' })
  const audioRef = String(body.audioRef ?? '')
  const key = s3KeyFromUrl(audioRef)
  if (!key || !key.startsWith('recordings/') || !key.split('/').includes(user.id)) throw createError({ statusCode: 400, message: 'Not your recording' })
  const durationSeconds = Math.max(0, Math.min(600, Math.round(Number(body.durationSeconds) || 0)))
  const db = useDb()
  await db.insert(speakingMockResponses).values({ mockId: mock.id, partId, position, audioRef, durationSeconds })
    .onConflictDoUpdate({ target: [speakingMockResponses.mockId, speakingMockResponses.partId, speakingMockResponses.position], set: { audioRef, durationSeconds } })
  await db.update(speakingMocks).set({ status: 'IN_PROGRESS' }).where(eq(speakingMocks.id, mock.id))
  return { ok: true }
})
