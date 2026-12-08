import * as z from 'zod/v4'
import { ARENA_LEVELS, ROOM_CATEGORY_IDS } from '../../../../shared/utils/speaking-arena'

const Body = z.object({
  title: z.string().max(80).optional(),
  category: z.enum(ROOM_CATEGORY_IDS as [string, ...string[]]),
  level: z.enum(ARENA_LEVELS),
  maxMembers: z.union([z.literal(2), z.literal(4), z.literal(6)]),
  durationMinutes: z.union([z.literal(10), z.literal(15), z.literal(20)]),
  format: z.enum(['FREE', 'TURNS']),
  turnSeconds: z.union([z.literal(60), z.literal(90), z.literal(120)]).default(90),
  isPrivate: z.boolean().default(false),
  topicId: z.string().guid().nullish()
})

// Opens a speaking room; the student who opens it is its host.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const body = Body.safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, message: 'Check the room’s settings' })
  const room = await createRoom(user.id, body.data)
  return { id: room.id, inviteCode: room.inviteCode }
})
