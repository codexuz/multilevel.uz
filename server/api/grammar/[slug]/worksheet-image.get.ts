// A picture used by this topic's questions, same-origin for the worksheet PDF.
export default defineEventHandler(async (event) => {
  const viewer = await optionalUser(event)
  const slug = String(getRouterParam(event, 'slug') ?? '')
  const url = String(getQuery(event).url ?? '')
  const img = await grammarWorksheetImage(slug, viewer, url)
  setHeader(event, 'Content-Type', img.type)
  setHeader(event, 'Cache-Control', 'private, max-age=3600')
  return img.body
})
