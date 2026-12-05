// The AI draws a picture: { prompt, shape?: 'wide' | 'square' } → { url }.
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const body = (await readBody<{ prompt?: string, shape?: string }>(event)) ?? {}
  return drawPicture(user, body.prompt, body.shape)
})
