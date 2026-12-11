// Saves the catalogue's order: { ids } first to last (admins). Tests not named keep their place.
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const body = (await readBody<{ ids?: unknown }>(event)) ?? {}
  const raw = Array.isArray(body.ids) ? body.ids.map(String) : []
  const ids = [...new Set(raw)].filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
  if (!ids.length || ids.length !== raw.length || ids.length > 2000) throw createError({ statusCode: 400, message: 'Send the tests in their new order' })
  return { saved: await setCatalogueOrder(ids) }
})
