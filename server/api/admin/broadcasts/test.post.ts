// Sends the draft to the admin alone: their Telegram and/or inbox, as `via` says.
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const body = (await readBody(event)) ?? {}
  return await sendTestBroadcast(admin.id, draftOf(body), broadcastVia(body.via))
})
