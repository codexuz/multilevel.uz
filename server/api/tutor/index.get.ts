// The learner's tutor chats, newest first, and today's messages left.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const [chats, usage] = await Promise.all([tutorChatsOf(user.id), tutorUsage(user)])
  return { chats, usage }
})
