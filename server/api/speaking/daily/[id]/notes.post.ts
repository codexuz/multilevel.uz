import * as z from 'zod/v4'

const Body = z.object({ strength: z.string().min(1).max(400), tip: z.string().max(400).optional() })

// A short note on another student's shared answer: one thing they did well, and a tip.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const body = Body.safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, message: 'Say one thing they did well' })
  return noteDaily(user.id, getRouterParam(event, 'id')!, body.data)
})
