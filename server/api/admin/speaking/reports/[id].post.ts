import * as z from 'zod/v4'

const Body = z.object({
  action: z.enum(['DISMISS', 'BAN', 'HIDE', 'UNBAN']),
  days: z.number().int().min(1).max(365).optional(),
  note: z.string().max(500).optional()
})

// A moderator decides on a report: dismiss it, pause the student, hide the recording, or lift a pause.
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const body = Body.safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, message: 'Choose what to do' })
  await resolveReport(getRouterParam(event, 'id')!, admin.id, body.data)
  return { ok: true }
})
