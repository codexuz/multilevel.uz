// Marks a task's wrong answers mastered without a retry, or opens them again ({ mastered }).
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const groupId = getRouterParam(event, 'groupId')
  if (!isGroupId(groupId)) throw createError({ statusCode: 404, message: 'Question not found' })
  const { mastered } = (await readBody<{ mastered?: unknown }>(event)) ?? {}
  return masterTask(user.id, groupId, mastered !== false)
})
