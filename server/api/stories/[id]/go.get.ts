// A slide's link (?s=<slide id>): counts the tap, then goes there.
export default defineEventHandler(async (event) => {
  const id = storyIdOf(event)
  const story = await liveStory(id)
  const slide = (story?.slides as StorySlide[] | undefined)?.find(s => s.id === getQuery(event).s)
  const link = slide?.linkUrl ? cleanStoryLink(slide.linkUrl) : null
  if (!story || !slide || !link) throw createError({ statusCode: 404, message: 'Link not found' })
  const { userId, counted } = await storyViewerOf(event, null)
  if (counted) await markStory(id, userId, slide.id, true)
  setResponseHeader(event, 'x-robots-tag', 'noindex')
  return sendRedirect(event, link, 302)
})
