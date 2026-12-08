// The Live Speaking reports for moderators (open ones first, or by status).
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const status = String(getQuery(event).status || 'OPEN').toUpperCase()
  return reportsQueue(['OPEN', 'DISMISSED', 'ACTIONED', 'ALL'].includes(status) ? status : 'OPEN')
})
