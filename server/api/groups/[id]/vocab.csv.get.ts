// Class vocabulary progress & attempts as a UTF-8 CSV spreadsheet.
export default defineEventHandler(async (event) => {
  const groupId = String(getRouterParam(event, 'id'))
  const { group } = await requireClassTeacher(event, groupId)
  const safeName = (group.name || 'class').replace(/[^\w-]+/g, '_').slice(0, 40)
  setHeader(event, 'content-type', 'text/csv; charset=utf-8')
  setHeader(event, 'content-disposition', `attachment; filename="vocab-${safeName}-${new Date().toISOString().slice(0, 10)}.csv"`)
  return `\uFEFF${await classVocabularyCsv(groupId)}`
})
