// One tutor chat with its messages.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const id = getRouterParam(event, 'id')
  if (!isGroupId(id)) throw createError({ statusCode: 404, message: 'Chat not found' })
  const chat = await ownChat(user.id, id)
  return { chat: { id: chat.id, title: chat.title, updatedAt: chat.updatedAt }, messages: await chatMessages(chat.id) }
})
