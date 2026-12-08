// How many people a broadcast would reach on Telegram and by email:
// ?role=ALL|STUDENTS|TEACHERS&exam=ANY|IELTS|MULTILEVEL&locale=ANY|uz|ru|en&via=TELEGRAM|EMAIL|BOTH.
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const q = getQuery(event)
  return await countAudience(broadcastAudience(q), broadcastVia(q.via))
})
