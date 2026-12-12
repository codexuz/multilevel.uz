// The daily speaking call: today's topic, the minutes left, and my recent calls.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const [today, recent] = await Promise.all([talkToday(user.id), recentTalks(user.id)])
  return { enabled: talkEnabled(), ...today, recent }
})
