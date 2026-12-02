export default defineEventHandler((event) => {
  const pin = getRouterParam(event, 'pin') ?? ''
  return getVocabLiveInfo(pin)
})
