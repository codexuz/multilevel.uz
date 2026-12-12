// Mee's notes on one of my calls: written the first time, then kept. { feedback: null } when the
// call was too short to say anything about.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const id = String(getRouterParam(event, 'id'))
  if (!isGroupId(id)) throw createError({ statusCode: 404, message: 'Call not found' })
  const body = await readBody<{ locale?: string }>(event).catch(() => null)
  const locale = body?.locale === 'uz' || body?.locale === 'ru' || body?.locale === 'en' ? body.locale : null
  return { feedback: await talkFeedback(user.id, id, locale) }
})
