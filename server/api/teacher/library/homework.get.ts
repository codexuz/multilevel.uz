// Where a deck or a grammar topic is set as homework in the teacher's groups: ?kind=DECK|GRAMMAR&id=…
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const q = getQuery(event)
  if (!isContentKind(q.kind)) throw createError({ statusCode: 400, message: 'kind: DECK or GRAMMAR' })
  return { homework: await contentHomework(user, q.kind, String(q.id ?? '')) }
})
