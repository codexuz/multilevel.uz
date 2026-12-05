export default defineEventHandler(async (event) => {
  const pin = getRouterParam(event, 'pin') ?? ''
  const body = await readBody<{
    playerId?: string
    token?: string
    optionIndex?: number
    optionText?: string
    roundId?: number
    /** A grammar question's answer (the shape practice sends). */
    answer?: unknown
  }>(event)
  return submitVocabLiveAnswer(pin, body ?? {})
})
