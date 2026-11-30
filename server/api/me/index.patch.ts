import { eq } from 'drizzle-orm'
import { users } from '../../database/schema'

/** Updates the signed-in user's display name and/or avatar image. */
export default defineEventHandler(async (event) => {
  const auth = await requireUser(event)
  const db = useDb()
  const [existing] = await db.select({
    id: users.id,
    name: users.name,
    avatarUrl: users.avatarUrl
  }).from(users).where(eq(users.id, auth.id)).limit(1)
  if (!existing) throw createError({ statusCode: 404, message: 'User not found' })

  const body = await readBody<{ name?: unknown, avatarUrl?: unknown }>(event)
  const patch: Partial<typeof users.$inferInsert> = {}

  if (body?.name !== undefined) {
    const name = String(body.name ?? '').replace(/\s+/g, ' ').trim()
    if (name.length < 2 || name.length > 80) {
      throw createError({ statusCode: 400, message: 'Name must be between 2 and 80 characters.' })
    }
    patch.name = name
  }

  if (body?.avatarUrl !== undefined) {
    if (body.avatarUrl === null || body.avatarUrl === '') {
      patch.avatarUrl = null
    } else {
      const url = String(body.avatarUrl).trim()
      if (url !== existing.avatarUrl) {
        const key = s3KeyFromUrl(url)
        if (!key || !key.startsWith(`avatars/${auth.id}/`)) {
          throw createError({ statusCode: 400, message: 'Upload your profile photo through the profile uploader.' })
        }
      }
      patch.avatarUrl = url
    }
  }

  if (!Object.keys(patch).length) {
    return { id: existing.id, name: existing.name, avatarUrl: existing.avatarUrl }
  }

  const [updated] = await db.update(users)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(users.id, auth.id))
    .returning({ id: users.id, name: users.name, avatarUrl: users.avatarUrl })

  return updated
})
