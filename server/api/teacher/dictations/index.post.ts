// A new dictation: { title, level?, visibility?, mode? } → { id }; then it is written in the studio.
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  return createDictation(user, body)
})
