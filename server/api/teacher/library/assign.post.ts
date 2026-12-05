// Sets a deck or a grammar topic to groups as homework: { kind: DECK | GRAMMAR, id, groupIds, dueAt?, note? }.
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  return assignContent(user, (await readBody(event)) ?? {})
})
