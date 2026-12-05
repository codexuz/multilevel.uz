// Which picture sources this site has: Unsplash (with its key). AI-drawn pictures are off.
export default defineEventHandler(async (event) => {
  await requireTeacher(event)
  return { unsplash: unsplashEnabled() }
})
