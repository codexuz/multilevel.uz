import { eq } from 'drizzle-orm'
import { successStories } from '../../../database/schema'

// Changes a success story (admins): any of its fields.
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const id = getRouterParam(event, 'id')
  if (!isGroupId(id)) throw createError({ statusCode: 404, message: 'Story not found' })
  const { values, errors } = cleanSuccessInput((await readBody<Record<string, unknown>>(event)) ?? {}, true)
  if (errors.length) throw createError({ statusCode: 400, message: errors[0] })
  const [row] = await useDb().update(successStories).set({ ...values, updatedAt: new Date() }).where(eq(successStories.id, id)).returning({ id: successStories.id })
  if (!row) throw createError({ statusCode: 404, message: 'Story not found' })
  await clearResultsCache()
  return successStoryById(id)
})
