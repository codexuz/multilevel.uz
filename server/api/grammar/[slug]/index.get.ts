export default defineEventHandler(async (event) => {
  const viewer = await optionalUser(event)
  const slug = String(getRouterParam(event, 'slug') ?? '')
  return grammarTopicForViewer(slug, viewer)
})
