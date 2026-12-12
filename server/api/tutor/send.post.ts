// A message to the tutor ({ chatId?, content, groupId?, locale? }): Mee's answer streams back as
// plain text; the chat's id and today's messages left come in the X-Chat-Id and X-Tutor-Left headers.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const body = (await readBody<{ chatId?: unknown, content?: unknown, groupId?: unknown, locale?: unknown }>(event)) ?? {}
  const { chatId, body: stream, left } = await sendToTutor(user, {
    chatId: isGroupId(body.chatId) ? body.chatId : null,
    content: typeof body.content === 'string' ? body.content : '',
    groupId: isGroupId(body.groupId) ? body.groupId : null,
    locale: typeof body.locale === 'string' ? body.locale : null
  })
  setResponseHeaders(event, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
    'X-Chat-Id': chatId,
    'X-Tutor-Left': String(left)
  })
  return sendStream(event, stream)
})
