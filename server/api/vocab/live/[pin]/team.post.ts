// A player picks their team in the lobby (games where students choose their teams).
export default defineEventHandler(async (event) => {
  const pin = getRouterParam(event, 'pin') ?? ''
  const body = await readBody<{ playerId?: string, token?: string, teamId?: string }>(event)
  return chooseVocabLiveTeam(pin, body ?? {})
})
