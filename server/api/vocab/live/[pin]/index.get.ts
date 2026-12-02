// A game's preview by PIN, before joining.
export default defineEventHandler(event => getVocabLiveInfo(getRouterParam(event, 'pin') ?? ''))
