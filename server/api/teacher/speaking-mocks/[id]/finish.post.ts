import { eq } from 'drizzle-orm'
import { speakingMocks } from '../../../../database/schema'

// The last turn is recorded: the mock exam is done and waits for the teacher's mark. The AI examiner
// starts marking it at once (when it is set up and today's limit allows), so a suggestion is ready
// by the time the teacher opens the answers. { locale }: the language of the AI's comments.
export default defineEventHandler(async (event) => {
  const user = await requireMockTeacher(event)
  let mock = await loadOwnMock(user, getRouterParam(event, 'id'))
  const body = await readBody(event).catch(() => null) as { locale?: unknown } | null
  if (mock.status !== 'DONE') {
    [mock] = await useDb().update(speakingMocks).set({ status: 'DONE', finishedAt: new Date() }).where(eq(speakingMocks.id, mock.id)).returning() as [typeof mock]
  }
  if (!mock.aiReviewId && speakingAiEnabled()) {
    await startMockAi(user, mock, typeof body?.locale === 'string' ? body.locale : null).catch((e) => {
      if (e?.statusCode !== 429) console.warn('[speaking-mock] AI marking not started:', e?.message)
    })
  }
  return { ok: true }
})
