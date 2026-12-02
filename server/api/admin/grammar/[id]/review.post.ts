export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const body = (await readBody<{ action?: string, note?: string, position?: number }>(event)) ?? {}
  return reviewGrammarTopic(admin, id, body)
})
