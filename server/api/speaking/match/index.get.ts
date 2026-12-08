// The searching page's regular check: keeps the student in the queue and says what is new.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  return pollQueue(user.id)
})
