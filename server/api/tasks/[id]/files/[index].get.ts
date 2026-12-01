import { and, eq } from 'drizzle-orm'
import { assignmentPieces, assignments, classMembers, teacherTasks } from '../../../../database/schema'

/**
 * Streams a teacher task attachment (`teacher_tasks.attachments[index]`) from S3 as a Blob download.
 * Allowed for the task's teacher, an admin, or a student in a group where this task was assigned.
 */
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const taskId = String(getRouterParam(event, 'id') ?? '')
  const index = Number(getRouterParam(event, 'index') ?? '')

  if (!/^[0-9a-f-]{36}$/i.test(taskId) || !Number.isInteger(index) || index < 0) {
    throw createError({ statusCode: 404, message: 'File not found' })
  }

  const db = useDb()
  const [task] = await db.select().from(teacherTasks).where(eq(teacherTasks.id, taskId)).limit(1)
  if (!task) throw createError({ statusCode: 404, message: 'Task not found' })

  let allowed = task.teacherId === user.id || user.role === 'admin'
  if (!allowed) {
    const [assigned] = await db
      .select({ id: assignmentPieces.id })
      .from(assignmentPieces)
      .innerJoin(assignments, eq(assignments.id, assignmentPieces.assignmentId))
      .innerJoin(classMembers, and(eq(classMembers.groupId, assignments.groupId), eq(classMembers.userId, user.id)))
      .where(eq(assignmentPieces.taskId, task.id))
      .limit(1)
    allowed = !!assigned
  }
  if (!allowed) throw createError({ statusCode: 403, message: 'Not allowed to download this file' })

  const files = Array.isArray(task.attachments) ? task.attachments as { name?: string, url?: string }[] : []
  const file = files[index]
  if (!file?.url) throw createError({ statusCode: 404, message: 'File not found' })

  return streamS3Download(event, file.url, file.name || 'attachment', 'courses/')
})
