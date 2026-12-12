// One ad's numbers (admins): per day and per place, with how many people saw and clicked it.
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const id = adIdOf(event)
  const [ad] = await listAdminAds(id)
  if (!ad) throw createError({ statusCode: 404, message: 'Ad not found' })
  return { ad, ...(await adStats(id)) }
})
