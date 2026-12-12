import { eq } from 'drizzle-orm'
import { stories } from '../../../database/schema'

// Deletes a story and who saw it (admins).
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const id = storyIdOf(event)
  const [row] = await useDb().delete(stories).where(eq(stories.id, id)).returning({ id: stories.id })
  if (!row) throw createError({ statusCode: 404, message: 'Story not found' })
  return { ok: true }
})
