import { eq } from 'drizzle-orm'
import { assignments } from '../../database/schema'

// Who has done an assignment, for the class's teacher: each student's hand-in of every piece and of
// the whole (with its result), and how many have done each piece.
export default defineEventHandler(async (event) => {
  const [a] = await useDb().select().from(assignments).where(eq(assignments.id, String(getRouterParam(event, 'id')))).limit(1)
  if (!a) throw createError({ statusCode: 404, message: 'Assignment not found' })
  await requireClassTeacher(event, a.groupId)
  const students = await groupStudents(a.groupId)
  const ids = students.map(s => s.id)
  const pieceMap = await piecesOf([a])
  const pieces = pieceMap.get(a.id) ?? []
  const progress = await assignmentProgress(a, pieces, ids)
  const view = await assignmentView(a, ids, pieceMap)
  return {
    ...view,
    students: students.map((s) => {
      const done = progress.get(s.id) ?? {}
      return { id: s.id, name: s.name, handIn: wholeHandIn(pieces, done), pieces: done, piecesDone: pieces.filter(p => done[p.id]).length }
    }).sort((x, y) => Number(!!y.handIn) - Number(!!x.handIn) || y.piecesDone - x.piecesDone || (y.handIn?.score ?? -1) - (x.handIn?.score ?? -1))
  }
})
