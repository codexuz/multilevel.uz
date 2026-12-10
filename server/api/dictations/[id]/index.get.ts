// A dictation to play (Discover): its recording and segments, without what they say until checked.
export default defineEventHandler(async (event) => {
  const viewer = await requireUser(event)
  return dictationForPlayer(viewer, String(getRouterParam(event, 'id') ?? ''))
})
