import { eq } from 'drizzle-orm'
import { users } from '../../database/schema'

// Turns notification messages on or off: Telegram messages from the bot, and emails.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const body = await readBody<{ telegram?: boolean, email?: boolean }>(event)
  const set: { telegramNotify?: boolean, emailNotify?: boolean } = {}
  if (typeof body?.telegram === 'boolean') set.telegramNotify = body.telegram
  if (typeof body?.email === 'boolean') set.emailNotify = body.email
  if (!Object.keys(set).length) throw createError({ statusCode: 400, message: 'telegram or email must be true or false' })
  await useDb().update(users).set({ ...set, updatedAt: new Date() }).where(eq(users.id, user.id))
  return { telegram: body.telegram, email: body.email }
})
