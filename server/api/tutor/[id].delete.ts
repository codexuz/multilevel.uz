// Deletes a tutor chat.
import { eq } from 'drizzle-orm'
import { tutorChats } from '../../database/schema'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const id = getRouterParam(event, 'id')
  if (!isGroupId(id)) throw createError({ statusCode: 404, message: 'Chat not found' })
  const chat = await ownChat(user.id, id)
  await useDb().delete(tutorChats).where(eq(tutorChats.id, chat.id))
  return { ok: true }
})
