// A finished game's results (players, then words) as a CSV file, for its host.
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const { csv, filename } = await liveGameResultsCsv(user, String(getRouterParam(event, 'id')))
  setResponseHeader(event, 'Content-Type', 'text/csv; charset=utf-8')
  setResponseHeader(event, 'Content-Disposition', `attachment; filename="${filename}"`)
  return csv
})
