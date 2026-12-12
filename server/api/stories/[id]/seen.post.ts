// A slide of a story was shown ({ slideId }). Admins are not counted.
export default defineEventHandler(async (event) => {
  const id = storyIdOf(event)
  const { slideId } = (await readBody<{ slideId?: unknown }>(event)) ?? {}
  const story = await liveStory(id)
  if (!story) throw createError({ statusCode: 404, message: 'Story not found' })
  const slide = (story.slides as StorySlide[]).find(s => s.id === slideId)
  if (!slide) throw createError({ statusCode: 400, message: 'No such slide' })
  const { userId, counted } = await storyViewerOf(event, null)
  if (counted) await markStory(id, userId, slide.id)
  return { ok: true }
})
