import { eq } from 'drizzle-orm'
import { speakingMocks } from '../../../../database/schema'

// Shares a finished mock exam's result with the candidate: a link that opens without sign-in (made
// once, kept until the teacher stops sharing). { ai }: whether it shows the AI's detailed feedback.
export default defineEventHandler(async (event) => {
  const user = await requireMockTeacher(event)
  const mock = await loadOwnMock(user, getRouterParam(event, 'id'))
  if (mock.status !== 'DONE') throw createError({ statusCode: 409, message: 'Finish the exam first' })
  const body = await readBody(event).catch(() => null) as { ai?: unknown } | null
  const shareAi = typeof body?.ai === 'boolean' ? body.ai : mock.shareAi
  const [row] = await useDb().update(speakingMocks).set({ shareToken: mock.shareToken ?? newShareToken(), shareAi })
    .where(eq(speakingMocks.id, mock.id)).returning({ token: speakingMocks.shareToken, ai: speakingMocks.shareAi })
  return row!
})
