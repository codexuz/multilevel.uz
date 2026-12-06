// Asks the AI examiner to mark a finished mock exam (or to try again after a failure). { locale }:
// the language of its comments. The marking is written in the background: GET the mock to follow it.
export default defineEventHandler(async (event) => {
  const user = await requireMockTeacher(event)
  const mock = await loadOwnMock(user, getRouterParam(event, 'id'))
  const body = await readBody(event).catch(() => null) as { locale?: unknown } | null
  return startMockAi(user, mock, typeof body?.locale === 'string' ? body.locale : null)
})
