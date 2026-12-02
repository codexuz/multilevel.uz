export default defineEventHandler(async (event) => {
  const pin = getRouterParam(event, 'pin') ?? ''
  const body = await readBody<{
    playerId?: string
    token?: string
    optionIndex?: number
    optionText?: string
    roundId?: number
  }>(event)
  return submitVocabLiveAnswer(pin, body ?? {})
})
