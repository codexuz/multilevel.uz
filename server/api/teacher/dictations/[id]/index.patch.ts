// Saves the studio's changes (only the fields given): title, settings, the recording and its segments.
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  return updateDictation(user, String(getRouterParam(event, 'id') ?? ''), body)
})
