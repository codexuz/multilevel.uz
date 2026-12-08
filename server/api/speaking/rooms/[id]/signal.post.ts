import * as z from 'zod/v4'

const Body = z.object({ to: z.string().guid(), data: z.record(z.string(), z.unknown()) })

// Passes a voice connection message (an offer, an answer, a network candidate) to another member.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const body = Body.safeParse(await readBody(event))
  if (!body.success || JSON.stringify(body.data.data).length > 20_000) throw createError({ statusCode: 400, message: 'Bad message' })
  await relaySignal(getRouterParam(event, 'id')!, user.id, body.data.to, body.data.data)
  return { ok: true }
})
