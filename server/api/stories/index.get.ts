/** The stories for this person's home page (?lang=uz), not seen first, with the slides they have seen. */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'no-store')
  const { viewer, userId } = await storyViewerOf(event, getQuery(event).lang)
  if (viewer.audience === 'admin') return { stories: [] }
  return { stories: await storiesFor(viewer, userId) }
})
