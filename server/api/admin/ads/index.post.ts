import { ads } from '../../../database/schema'

// Makes an ad (admins).
export default defineEventHandler(async (event): Promise<AdminAd> => {
  const admin = await requireAdmin(event)
  const { values, errors } = cleanAdInput((await readBody<Record<string, unknown>>(event)) ?? {})
  if (errors.length) throw createError({ statusCode: 400, message: errors[0] })
  const [row] = await useDb().insert(ads).values({ ...(values as typeof ads.$inferInsert), createdById: admin.id }).returning({ id: ads.id })
  return (await listAdminAds(row!.id))[0]!
})
