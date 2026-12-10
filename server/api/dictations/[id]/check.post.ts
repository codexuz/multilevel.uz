// A finished go: { answers: { [segmentId or blankId]: text } } → its mark, the right answers and the script.
export default defineEventHandler(async (event) => {
  const viewer = await requireUser(event)
  const body = (await readBody<{ answers?: unknown }>(event)) ?? {}
  return checkDictation(viewer, String(getRouterParam(event, 'id') ?? ''), body.answers)
})
