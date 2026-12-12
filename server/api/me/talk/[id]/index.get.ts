// One of my calls: what was said, and Mee's notes if written.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const id = String(getRouterParam(event, 'id'))
  if (!isGroupId(id)) throw createError({ statusCode: 404, message: 'Call not found' })
  return await talkById(user.id, id)
})
