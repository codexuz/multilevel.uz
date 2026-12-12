import { eq } from 'drizzle-orm'
import { ads } from '../../../database/schema'

// Deletes an ad and its numbers (admins). Pausing keeps them.
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const id = adIdOf(event)
  const [row] = await useDb().delete(ads).where(eq(ads.id, id)).returning({ id: ads.id })
  if (!row) throw createError({ statusCode: 404, message: 'Ad not found' })
  return { ok: true }
})
