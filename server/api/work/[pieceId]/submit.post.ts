// Hands in a task set for one of my groups: { text, recordings: [{ audioUrl, durationSeconds }], files: [{ name, url, size, type }] }.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  return handInTask(user.id, String(getRouterParam(event, 'pieceId')), (await readBody(event)) ?? {})
})
