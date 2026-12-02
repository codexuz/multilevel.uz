// A group's live vocabulary games played in class mode, with each student's result.
export default defineEventHandler(async (event) => {
  const { group } = await requireClassTeacher(event, String(getRouterParam(event, 'id')))
  return { games: await classLiveGames(group.id) }
})
