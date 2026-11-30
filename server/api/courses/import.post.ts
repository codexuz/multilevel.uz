// A course file ("mockmee/course") made into a new course of mine: private and unpublished. Returns the
// new course, what it holds, and what could not come across (`skipped`).
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  return importCourse(await readBody(event), user.id)
})
