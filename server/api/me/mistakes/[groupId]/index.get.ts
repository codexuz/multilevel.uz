// One task of the notebook to retry, without its keys.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const groupId = getRouterParam(event, 'groupId')
  if (!isGroupId(groupId)) throw createError({ statusCode: 404, message: 'Question not found' })
  return notebookTask(user.id, groupId)
})
