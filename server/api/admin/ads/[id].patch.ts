import { eq } from 'drizzle-orm'
import { ads } from '../../../database/schema'

// Changes an ad: any of its fields, e.g. { active: false } to pause it (admins).
export default defineEventHandler(async (event): Promise<AdminAd> => {
  await requireAdmin(event)
  const id = adIdOf(event)
  const { values, errors } = cleanAdInput((await readBody<Record<string, unknown>>(event)) ?? {}, true)
  if (errors.length) throw createError({ statusCode: 400, message: errors[0] })
  const [row] = await useDb().update(ads).set({ ...(values as Partial<typeof ads.$inferInsert>), updatedAt: new Date() }).where(eq(ads.id, id)).returning({ id: ads.id })
  if (!row) throw createError({ statusCode: 404, message: 'Ad not found' })
  return (await listAdminAds(id))[0]!
})
