// Every success story (admins), in their order.
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  return allSuccessStories()
})
