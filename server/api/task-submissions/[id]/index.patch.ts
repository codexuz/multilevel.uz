// The teacher's mark on the task's scale and a comment ({ mark, comment }), or a return for a redo ({ action: 'RETURN', comment }).
export default defineEventHandler(async (event) => {
  return markHandIn(event, String(getRouterParam(event, 'id')), (await readBody(event)) ?? {})
})
