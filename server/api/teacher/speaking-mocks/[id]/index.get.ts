import { asc, eq } from 'drizzle-orm'
import { speakingMockResponses } from '../../../../database/schema'

// One Speaking mock exam: who, which test, the answers kept so far, and (while the test is there)
// its Speaking paper to run it or to listen along; the AI's marking, and whether it is shared.
export default defineEventHandler(async (event) => {
  const user = await requireMockTeacher(event)
  const mock = await loadOwnMock(user, getRouterParam(event, 'id'))
  const responses = await useDb().select({
    partId: speakingMockResponses.partId,
    position: speakingMockResponses.position,
    audioRef: speakingMockResponses.audioRef,
    durationSeconds: speakingMockResponses.durationSeconds
  }).from(speakingMockResponses).where(eq(speakingMockResponses.mockId, mock.id)).orderBy(asc(speakingMockResponses.createdAt))
  let speaking: ReturnType<typeof paperSection>['speaking'] = []
  // The test as it was opened when the mock started (no new access checks: the answers stay listenable).
  const found = await mockPartsOf(mock.testId)
  if (found) speaking = paperSection(found.section).speaking
  const [ai, aiLeft] = await Promise.all([mockAiState(mock), mockAiLeft(user)])
  return {
    mock,
    ai,
    aiEnabled: speakingAiEnabled(),
    aiLeft,
    responses: responses.map(r => ({ ...r, audioUrl: sign(r.audioRef) ?? r.audioRef })),
    speaking
  }
})
