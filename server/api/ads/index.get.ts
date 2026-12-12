/**
 * The ad for a slot: ?placement=dashboard&lang=uz&skip=<ids hidden today>. { ad: null } when none
 * fits. Open to visitors not signed in (the answer pages have a slot).
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'no-store')
  const q = getQuery(event)
  if (!isAdPlacement(q.placement)) throw createError({ statusCode: 400, message: 'No such ad place' })
  const skip = String(q.skip ?? '').split(',').filter(id => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 20)
  const { viewer, key } = await adViewerOf(event, q.lang)
  return { ad: await pickAd(q.placement, viewer, key, skip) }
})
