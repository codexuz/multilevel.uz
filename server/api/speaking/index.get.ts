// The Live Speaking lobby: the student's numbers, who is online, the rooms, the Daily Topic, the week's top speakers.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  return lobby(user.id)
})
