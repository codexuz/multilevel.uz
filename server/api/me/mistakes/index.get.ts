// The mistakes notebook: every task with a wrong answer or saved, newest first, and the tab counts.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const groups = await notebookOf(user.id)
  return { groups, counts: mistakeCounts(groups) }
})
