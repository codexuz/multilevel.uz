// A room: as it stands now, or after it ended, what was said about the student (the summary).
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const id = getRouterParam(event, 'id')!
  const view = await roomView(id, user.id)
  if (!view) throw createError({ statusCode: 404, message: 'Room not found' })
  const isMember = view.members.some(m => m.id === user.id)
  if (view.isPrivate && !isMember && getQuery(event).code !== (await roomInviteCode(id))) throw createError({ statusCode: 403, message: 'This room is private: you need the invite link', data: { code: 'PRIVATE' } })
  if (['OPEN', 'ACTIVE'].includes(view.status)) return { room: view, summary: null }
  return { room: view, summary: isMember ? await roomSummary(id, user.id) : null }
})
