import { eq } from 'drizzle-orm'
import { taskSubmissions, teacherTasks } from '../../../../database/schema'

/**
 * Streams a student's submitted group-task file (`task_submissions.files[index]`) from S3 as a Blob download.
 * Allowed for the submitting student, the task's teacher, or an admin.
 */
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const submissionId = String(getRouterParam(event, 'id') ?? '')
  const index = Number(getRouterParam(event, 'index') ?? '')

  if (!/^[0-9a-f-]{36}$/i.test(submissionId) || !Number.isInteger(index) || index < 0) {
    throw createError({ statusCode: 404, message: 'File not found' })
  }

  const db = useDb()
  const [sub] = await db.select().from(taskSubmissions).where(eq(taskSubmissions.id, submissionId)).limit(1)
  if (!sub) throw createError({ statusCode: 404, message: 'Submission not found' })

  let allowed = sub.userId === user.id || user.role === 'admin'
  if (!allowed) {
    const [task] = await db.select({ teacherId: teacherTasks.teacherId })
      .from(teacherTasks).where(eq(teacherTasks.id, sub.taskId)).limit(1)
    allowed = task?.teacherId === user.id
  }
  if (!allowed) throw createError({ statusCode: 403, message: 'Not allowed to download this file' })

  const files = Array.isArray(sub.files) ? sub.files as { name?: string, url?: string }[] : []
  const file = files[index]
  if (!file?.url) throw createError({ statusCode: 404, message: 'File not found' })

  return streamS3Download(event, file.url, file.name || 'attachment', 'courses/submissions/')
})
