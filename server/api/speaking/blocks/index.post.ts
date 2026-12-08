import * as z from 'zod/v4'

// Blocks a student: they are never matched or put in a room together again.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const body = z.object({ userId: z.string().guid() }).safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, message: 'Who?' })
  await block(user.id, body.data.userId)
  return { ok: true }
})
