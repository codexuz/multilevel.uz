// A retry of a task ({ answers: { itemId: answer }, reveal? }): marked, with the keys.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const groupId = getRouterParam(event, 'groupId')
  if (!isGroupId(groupId)) throw createError({ statusCode: 404, message: 'Question not found' })
  const body = (await readBody<{ answers?: unknown, reveal?: unknown }>(event)) ?? {}
  const answers: Record<string, string> = {}
  if (body.answers && typeof body.answers === 'object') {
    for (const [k, v] of Object.entries(body.answers as Record<string, unknown>).slice(0, 100)) if (typeof v === 'string') answers[k] = v
  }
  return checkTask(user.id, groupId, answers, { reveal: body.reveal === true })
})
