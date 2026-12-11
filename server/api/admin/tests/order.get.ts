// The catalogue's order of an exam's published public tests, for arranging it (admins).
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const exam = getQuery(event).exam === 'IELTS' ? 'IELTS' : 'MULTILEVEL'
  return catalogueOrder(exam)
})
