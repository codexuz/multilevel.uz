export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const q = getQuery(event)
  const status = typeof q.status === 'string' && q.status !== 'ALL' ? q.status : null
  const topics = await adminGrammarTopics(status)
  return { topics }
})
