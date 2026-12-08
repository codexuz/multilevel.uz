import * as z from 'zod/v4'

const Body = z.object({
  targetId: z.string().guid(),
  rating: z.number().int().min(1).max(5),
  strength: z.string().max(400).optional(),
  tip: z.string().max(400).optional()
})

// After a room: stars, one thing they did well and one tip, for another member.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const body = Body.safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, message: 'Choose 1 to 5 stars' })
  return giveFeedback(getRouterParam(event, 'id')!, user.id, body.data)
})
