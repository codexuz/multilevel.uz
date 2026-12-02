export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const pin = getRouterParam(event, 'pin') ?? ''
  const body = await readBody<{ action?: string, playerId?: string }>(event)
  return hostActionVocabLive(pin, user, body ?? {})
})
