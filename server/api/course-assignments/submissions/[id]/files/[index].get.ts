import { eq } from 'drizzle-orm'
import { courseAssignmentSubmissions } from '../../../../../database/schema'

/**
 * Streams a student's submitted assignment attachment directly from S3 with `Content-Disposition: attachment`
 * so teachers (and the submitting student) download the file as a Blob without opening raw S3 URLs.
 */
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const submissionId = String(getRouterParam(event, 'id') ?? '')
  const index = Number(getRouterParam(event, 'index') ?? '')

  if (!/^[0-9a-f-]{36}$/i.test(submissionId) || !Number.isInteger(index) || index < 0) {
    throw createError({ statusCode: 404, message: 'File not found' })
  }

  const db = useDb()
  const [sub] = await db.select().from(courseAssignmentSubmissions).where(eq(courseAssignmentSubmissions.id, submissionId)).limit(1)
  if (!sub) throw createError({ statusCode: 404, message: 'Submission not found' })

  const lesson = await findLesson(sub.lessonId)
  const course = await findCourse(lesson.courseId)
  const allowed = course.teacherId === user.id || user.role === 'admin' || sub.userId === user.id
  if (!allowed) {
    throw createError({ statusCode: 403, message: 'Not allowed to download this file' })
  }

  const file = (sub.attachments ?? [])[index]
  if (!file?.url) throw createError({ statusCode: 404, message: 'File not found' })

  return streamS3Download(event, file.url, file.name || 'attachment', 'courses/')
})
