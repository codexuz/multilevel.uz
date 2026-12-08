import * as z from 'zod/v4'

const Body = z.object({
  cuts: z.array(z.object({ itemId: z.string().uuid(), start: z.number(), end: z.number() })).max(12),
  confirm: z.boolean().default(false)
})

// Saves where each part is in the full recording; confirmed places let students play a part on its own.
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const id = getRouterParam(event, 'id')!
  await assertCanManageTest(user, id)
  const body = Body.safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, message: 'The parts’ places are not valid' })
  return saveCuts(id, body.data.cuts, body.data.confirm)
})
