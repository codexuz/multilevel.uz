import { eq } from 'drizzle-orm'
import { stories } from '../../../database/schema'

// The row's order ({ ids }, first to last) (admins). Stories left out keep their place after these.
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { ids } = (await readBody<{ ids?: unknown }>(event)) ?? {}
  const list = Array.isArray(ids) ? ids.filter((v): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)).slice(0, 200) : []
  if (!list.length) throw createError({ statusCode: 400, message: 'No stories given' })
  await useDb().transaction(async (tx) => {
    for (const [i, id] of list.entries()) await tx.update(stories).set({ sortOrder: i }).where(eq(stories.id, id))
  })
  return { ok: true }
})
