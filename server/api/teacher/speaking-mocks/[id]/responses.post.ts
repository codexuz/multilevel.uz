import { eq } from 'drizzle-orm'
import { speakingMockResponses, speakingParts } from '../../../../database/schema'

// Keeps one answer: { partId, position, audioRef, durationSeconds }. Sent as soon as it is recorded,
// and again from the device until it is in, so it is taken whenever it comes: during the exam, after
// it is finished, or once the test has changed or gone. It must be the teacher's own upload, and a
// turn of the test while the test is there; recording a turn again replaces it. The last answer of a
// finished exam starts the AI's marking, if it has not started.
export default defineEventHandler(async (event) => {
  const user = await requireMockTeacher(event)
  const mock = await loadOwnMock(user, getRouterParam(event, 'id'))
  const body = (await readBody(event)) ?? {}
  const position = Math.max(0, Math.min(50, Math.floor(Number(body.position) || 0)))
  const partId = String(body.partId ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(partId)) throw createError({ statusCode: 400, message: 'Not a turn of this test' })
  const found = await mockPartsOf(mock.testId)
  if (found) {
    if (!mockTurns(found.parts).has(`${partId}:${position}`)) throw createError({ statusCode: 400, message: 'Not a turn of this test' })
  } else {
    const [part] = await useDb().select({ id: speakingParts.id }).from(speakingParts).where(eq(speakingParts.id, partId)).limit(1)
    if (!part) throw createError({ statusCode: 400, message: 'Not a turn of this test' })
  }
  const audioRef = String(body.audioRef ?? '')
  const key = s3KeyFromUrl(audioRef)
  if (!key || !key.startsWith('recordings/') || !key.split('/').includes(user.id)) throw createError({ statusCode: 400, message: 'Not your recording' })
  const durationSeconds = Math.max(0, Math.min(600, Math.round(Number(body.durationSeconds) || 0)))
  await useDb().insert(speakingMockResponses).values({ mockId: mock.id, partId, position, audioRef, durationSeconds })
    .onConflictDoUpdate({ target: [speakingMockResponses.mockId, speakingMockResponses.partId, speakingMockResponses.position], set: { audioRef, durationSeconds } })
  if (mock.status === 'DONE' && !mock.aiReviewId && speakingAiEnabled() && await mockComplete(mock)) {
    await startMockAi(user, mock, null).catch(() => {})
  }
  return { ok: true }
})
