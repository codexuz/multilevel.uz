// One of my tasks, to edit.
export default defineEventHandler(async (event) => {
  const { task } = await requireTaskOwner(event, String(getRouterParam(event, 'id')))
  return task
})
