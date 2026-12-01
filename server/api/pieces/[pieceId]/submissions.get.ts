import { desc, eq } from 'drizzle-orm'
import { assignmentPieces, assignments, taskSubmissions, teacherTasks } from '../../../database/schema'
import type { TaskMarking } from '../../../../shared/utils/tasks'

// A task piece's hand-ins, for the group's teacher: each student's latest hand-in (and how many), to review.
export default defineEventHandler(async (event) => {
  const pieceId = String(getRouterParam(event, 'pieceId'))
  if (!/^[0-9a-f-]{36}$/i.test(pieceId)) throw createError({ statusCode: 404, message: 'Not found' })
  const db = useDb()
  const [row] = await db.select({ piece: assignmentPieces, groupId: assignments.groupId, task: teacherTasks }).from(assignmentPieces)
    .innerJoin(assignments, eq(assignments.id, assignmentPieces.assignmentId))
    .innerJoin(teacherTasks, eq(teacherTasks.id, assignmentPieces.taskId))
    .where(eq(assignmentPieces.id, pieceId)).limit(1)
  if (!row) throw createError({ statusCode: 404, message: 'Not found' })
  await requireClassTeacher(event, row.groupId)
  const students = await groupStudents(row.groupId)
  const subs = await db.select().from(taskSubmissions).where(eq(taskSubmissions.pieceId, pieceId)).orderBy(desc(taskSubmissions.submittedAt))
  const marking = row.task.marking as TaskMarking
  return {
    piece: { id: pieceId, title: row.task.title, scale: marking.scale, passMark: marking.passMark, mode: marking.mode },
    students: students.map((s) => {
      const mine = subs.filter(x => x.userId === s.id)
      const latest = mine[0]
      return { id: s.id, name: s.name, avatarUrl: s.avatarUrl, count: mine.length, latest: latest ? { id: latest.id, status: latest.status, aiPercent: latest.aiPercent, finalPercent: latest.finalPercent, submittedAt: latest.submittedAt, late: latest.late } : null }
    }).sort((a, b) => Number(!!b.latest) - Number(!!a.latest) || a.name.localeCompare(b.name))
  }
})
