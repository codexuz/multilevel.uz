// A player picks another avatar (shared/utils/live-avatars.ts).
export default defineEventHandler(async (event) => {
  const pin = getRouterParam(event, 'pin') ?? ''
  const body = await readBody<{ playerId?: string, token?: string, avatar?: string }>(event)
  return setVocabLiveAvatar(pin, body ?? {})
})
