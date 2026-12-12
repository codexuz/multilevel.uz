// Which of these tasks the user saved ({ groupIds }), for the bookmarks in a result's review.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const { groupIds } = (await readBody<{ groupIds?: unknown }>(event)) ?? {}
  const ids = Array.isArray(groupIds) ? groupIds.filter(isGroupId).slice(0, 200) : []
  return { saved: await savedGroupsOf(user.id, ids) }
})
