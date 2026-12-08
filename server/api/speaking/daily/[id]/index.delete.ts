// Deletes the student's answer (and its recording).
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  await deleteDaily(user.id, getRouterParam(event, 'id')!)
  return { ok: true }
})
