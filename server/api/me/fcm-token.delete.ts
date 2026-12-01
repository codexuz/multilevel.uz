import { and, eq } from 'drizzle-orm'
import { sessions } from '../../database/schema'
import { REFRESH_COOKIE, verifyRefreshToken } from '../../utils/jwt'

/** Clears the caller's FCM push token from their current device session. */
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const rt = getCookie(event, REFRESH_COOKIE)
  if (!rt) return { ok: true }

  let claims
  try {
    claims = await verifyRefreshToken(rt)
  } catch {
    return { ok: true }
  }

  await useDb().update(sessions)
    .set({ fcmToken: null })
    .where(and(eq(sessions.id, claims.sid), eq(sessions.userId, user.id)))

  return { ok: true }
})
