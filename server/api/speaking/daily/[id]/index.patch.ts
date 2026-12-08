import * as z from 'zod/v4'

// Shares the answer with other students, or makes it private again.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const body = z.object({ shared: z.boolean() }).safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, message: 'Shared or not?' })
  await shareDaily(user.id, getRouterParam(event, 'id')!, body.data.shared)
  return { ok: true }
})
