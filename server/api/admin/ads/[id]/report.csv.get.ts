// One ad's numbers per day and place as a CSV file, to send to the advertiser (admins).
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const id = adIdOf(event)
  const [ad] = await listAdminAds(id)
  if (!ad) throw createError({ statusCode: 404, message: 'Ad not found' })
  const { rows } = await adStats(id)
  const csv = adReportCsv(ad.title, rows)
  const name = `ad-${ad.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'report'}.csv`
  setResponseHeader(event, 'content-type', 'text/csv; charset=utf-8')
  setResponseHeader(event, 'content-disposition', `attachment; filename="${name}"`)
  return csv
})
