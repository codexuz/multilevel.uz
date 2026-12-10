import * as z from 'zod/v4'
import { REPORT_REASONS } from '../../../shared/utils/speaking-arena'

const Body = z.object({
  reportedId: z.string().guid(),
  reason: z.enum(REPORT_REASONS),
  details: z.string().max(1000).optional(),
  roomId: z.string().guid().nullish(),
  entryId: z.string().guid().nullish(),
  alsoBlock: z.boolean().default(true)
})

// Reports a student to the moderators (and, unless they say otherwise, blocks them).
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const body = Body.safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, message: 'Choose a reason' })
  const row = await reportSpeaker(user.id, body.data)
  return { id: row.id }
})
