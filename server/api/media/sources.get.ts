// Which picture sources this site has: Unsplash (with its key) and the AI (with its key).
export default defineEventHandler(async (event) => {
  await requireTeacher(event)
  return { unsplash: unsplashEnabled(), ai: !!process.env.OPENAI_API_KEY }
})
