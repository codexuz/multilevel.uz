import { eq } from 'drizzle-orm'
import { users } from '../../database/schema'

// The student accepted the community guidelines (needed once, before they talk to anyone).
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  await useDb().update(users).set({ speakingGuidelinesAt: new Date() }).where(eq(users.id, user.id))
  return { ok: true }
})
