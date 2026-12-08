import * as z from 'zod/v4'
import { MATCH_TOPIC_IDS } from '../../../../shared/utils/speaking-arena'

const Body = z.object({
  topic: z.enum(MATCH_TOPIC_IDS as [string, ...string[]]).default('RANDOM'),
  durationMinutes: z.union([z.literal(5), z.literal(10), z.literal(15)]).default(10),
  similarLevel: z.boolean().default(true)
})

// Starts looking for a partner (Quick Match).
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const body = Body.safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, message: 'Check the match settings' })
  return joinQueue(user.id, body.data)
})
