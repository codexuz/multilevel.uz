import { speakingMocks } from '../../../database/schema'

// Starts a Speaking mock exam: { candidateName, testId } (a test with Multilevel Speaking).
export default defineEventHandler(async (event) => {
  const user = await requireMockTeacher(event)
  const body = (await readBody(event)) ?? {}
  const candidateName = cleanCandidateName(body.candidateName)
  if (!candidateName) throw createError({ statusCode: 400, message: 'Type the candidate’s name' })
  const { test } = await mockSpeakingOf(user, String(body.testId ?? ''))
  const [row] = await useDb().insert(speakingMocks).values({ teacherId: user.id, testId: test.id, testTitle: test.title, candidateName }).returning({ id: speakingMocks.id })
  return { id: row!.id }
})
