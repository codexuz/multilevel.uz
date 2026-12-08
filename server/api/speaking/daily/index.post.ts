import * as z from 'zod/v4'

const Body = z.object({
  audioUrl: z.string().url(),
  durationSeconds: z.number().min(0).max(600),
  shared: z.boolean().default(false),
  ai: z.boolean().default(false)
})

// Saves the student's answer to today's topic (a new recording replaces the old one).
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const body = Body.safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, message: 'Record your answer first' })
  return submitDaily(user.id, body.data)
})
