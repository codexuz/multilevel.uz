// The words missed in a finished game, as a new deck to practise (set to the class in class mode).
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const body = await readBody<{ groupIds?: string[] }>(event)
  return practiceDeckFromGame(user, String(getRouterParam(event, 'id')), body ?? {})
})
