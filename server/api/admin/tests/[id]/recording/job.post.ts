import * as z from 'zod/v4'

const Body = z.object({ kind: z.enum(['TRANSCRIBE', 'EXPLAIN', 'ALL']), overwrite: z.boolean().optional() })

// Starts a background job on the full recording: transcribe it and find the parts, explain the answers, or both.
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const id = getRouterParam(event, 'id')!
  await assertCanManageTest(user, id)
  const body = Body.safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, message: 'Choose what to do with the recording' })
  return startRecordingJob(id, body.data.kind, { overwrite: body.data.overwrite, userId: user.id })
})
