// A message to the tutor ({ chatId?, content, groupId?, practice?, locale? }; `practice`: the paper open in practice mode): Mee's answer streams back as
// plain text; the chat's id and today's messages left come in the X-Chat-Id and X-Tutor-Left headers.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const body = (await readBody<{ chatId?: unknown, content?: unknown, groupId?: unknown, practice?: any, locale?: unknown }>(event)) ?? {}
  const p = body.practice
  const practice = p && typeof p === 'object' && typeof p.slug === 'string' && typeof p.skill === 'string'
    ? { slug: p.slug.slice(0, 200), skill: p.skill, partNumber: Number(p.partNumber) || null, answers: p.answers ?? null, essays: p.essays ?? null }
    : null
  const { chatId, body: stream, left } = await sendToTutor(user, {
    chatId: isGroupId(body.chatId) ? body.chatId : null,
    content: typeof body.content === 'string' ? body.content : '',
    groupId: isGroupId(body.groupId) ? body.groupId : null,
    practice,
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
