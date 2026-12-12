// Saves a task to the notebook, or takes it out of Saved ({ saved }).
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const groupId = getRouterParam(event, 'groupId')
  if (!isGroupId(groupId)) throw createError({ statusCode: 404, message: 'Question not found' })
  const { saved } = (await readBody<{ saved?: unknown }>(event)) ?? {}
  return saveTask(user.id, groupId, saved !== false)
})
