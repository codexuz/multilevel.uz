// Every story, in the row's order, with viewers, people who saw it all, and link taps (admins).
export default defineEventHandler(async (event): Promise<AdminStory[]> => {
  await requireAdmin(event)
  return listAdminStories()
})
