import { eq } from 'drizzle-orm'
import { users } from '../../../../database/schema'

export default defineEventHandler(async (event) => {
  const pin = getRouterParam(event, 'pin') ?? ''
  const body = await readBody<{ name?: string, avatar?: string }>(event)
  const auth = await optionalUser(event)

  let userInfo: { id: string, name?: string | null, avatarUrl?: string | null } | null = null
  if (auth) {
    const [row] = await useDb()
      .select({ id: users.id, name: users.name, avatarUrl: users.avatarUrl })
      .from(users)
      .where(eq(users.id, auth.id))
      .limit(1)
    userInfo = row ?? { id: auth.id }
  }

  return joinVocabLiveGame(pin, String(body?.name ?? ''), userInfo, body?.avatar)
})
