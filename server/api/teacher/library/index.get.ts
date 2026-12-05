// The teacher's library: their vocabulary decks and grammar topics in one list.
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  return { items: await teacherLibrary(user) }
})
