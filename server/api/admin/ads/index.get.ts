// Every ad, newest first, with its views, clicks and reach (admins).
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  return listAdminAds()
})
