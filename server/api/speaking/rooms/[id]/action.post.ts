import * as z from 'zod/v4'

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('hand') }),
  z.object({ action: z.literal('lower'), userId: z.string().guid() }),
  z.object({ action: z.literal('pass') }),
  z.object({ action: z.literal('skip') }),
  z.object({ action: z.literal('question'), delta: z.number().int().min(-1).max(1).optional() }),
  z.object({ action: z.literal('mute'), muted: z.boolean() }),
  z.object({ action: z.literal('lock'), locked: z.boolean() }),
  z.object({ action: z.literal('remove'), userId: z.string().guid() }),
  z.object({ action: z.literal('end') })
])

// Something a member does in the room: raise a hand, pass the turn, the next question; the host's controls.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const body = Body.safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, message: 'Unknown action' })
  await act(getRouterParam(event, 'id')!, user.id, body.data)
  return { ok: true }
})
