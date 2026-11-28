// A round's answers: { answers: [{ cardId, correct }], durationSeconds? }; moves each card on its schedule, logs the attempt, and gives XP.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const deck = await requireStudentDeck(user.id, String(getRouterParam(event, 'id')))
  const body = await readBody<{ answers?: { cardId?: unknown, correct?: unknown }[], durationSeconds?: unknown }>(event)
  const answers = body?.answers
  if (!Array.isArray(answers)) throw createError({ statusCode: 400, message: 'answers: a list' })
  const durationSeconds = typeof body?.durationSeconds === 'number' ? body.durationSeconds : null
  return await recordAnswers(user.id, deck, answers.slice(0, 100).map(a => ({ cardId: String(a?.cardId), correct: a?.correct === true })), { durationSeconds })
})
