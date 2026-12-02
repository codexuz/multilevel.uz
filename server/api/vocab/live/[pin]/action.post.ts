import type { VocabLiveConfig } from '../../../../../shared/utils/vocab-live'

// The host's controls (start, next, pause, teams, settings…): see hostActionVocabLive.
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const pin = getRouterParam(event, 'pin') ?? ''
  const body = await readBody<{ action?: string, playerId?: string, playerIds?: string[], teamId?: string | null, name?: string, emoji?: string, seconds?: number, config?: Partial<VocabLiveConfig> }>(event)
  return hostActionVocabLive(pin, user, body ?? {})
})
