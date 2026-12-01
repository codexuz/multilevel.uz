/**
 * Streams a course lesson/assignment attachment (`lesson.files[index]`) from S3 with
 * `Content-Disposition: attachment` so students and teachers download it as a Blob without opening S3 URLs.
 */
export default defineEventHandler(async (event) => {
  const viewer = await optionalUser(event)
  const lessonId = String(getRouterParam(event, 'id') ?? '')
  const index = Number(getRouterParam(event, 'index') ?? '')

  if (!/^[0-9a-f-]{36}$/i.test(lessonId) || !Number.isInteger(index) || index < 0) {
    throw createError({ statusCode: 404, message: 'File not found' })
  }

  const lesson = await findLesson(lessonId)
  const course = await findCourse(lesson.courseId)
  const access = await accessTo(viewer, course)
  if (!access.teaches && !access.learn) {
    throw createError({ statusCode: 403, message: 'Enroll in the course to download this file' })
  }

  const files = Array.isArray(lesson.files) ? lesson.files as { name?: string, url?: string }[] : []
  const file = files[index]
  if (!file?.url) throw createError({ statusCode: 404, message: 'File not found' })

  return streamS3Download(event, file.url, file.name || 'attachment', 'courses/')
})
