// Task hand-ins waiting for me (marked by the AI, waiting, or not markable by it), oldest first;
// ?groupId= or ?pieceId= narrows it.
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const q = getQuery(event)
  return toMark(user.id, { groupId: typeof q.groupId === 'string' ? q.groupId : undefined, pieceId: typeof q.pieceId === 'string' ? q.pieceId : undefined })
})
