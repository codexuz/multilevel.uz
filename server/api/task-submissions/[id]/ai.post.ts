import { eq } from 'drizzle-orm'
import { taskSubmissions } from '../../../database/schema'
import type { TaskMarking } from '../../../../shared/utils/tasks'

// Asks the AI to mark a hand-in (again): one it could not mark, or one the teacher wants a second look at.
export default defineEventHandler(async (event) => {
  const r = await requireSubmissionTeacher(event, String(getRouterParam(event, 'id')))
  if ((r.task.marking as TaskMarking).mode === 'TEACHER_ONLY') throw createError({ statusCode: 400, message: 'This task is marked by you only' })
  if (r.sub.status === 'MARKING') throw createError({ statusCode: 409, message: 'The AI is marking it already' })
  await useDb().update(taskSubmissions).set({ status: 'MARKING', updatedAt: new Date() }).where(eq(taskSubmissions.id, r.sub.id))
  void markTaskSubmission(r.sub.id)
  return { status: 'MARKING' }
})
