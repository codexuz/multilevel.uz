import { eq } from 'drizzle-orm'
import { assignmentPieces, teacherTasks } from '../../database/schema'

// Deletes one of my tasks that was never set; one that was set is archived instead (its hand-ins stay).
export default defineEventHandler(async (event) => {
  const { task } = await requireTaskOwner(event, String(getRouterParam(event, 'id')))
  const db = useDb()
  const [used] = await db.select({ id: assignmentPieces.id }).from(assignmentPieces).where(eq(assignmentPieces.taskId, task.id)).limit(1)
  if (used) {
    await db.update(teacherTasks).set({ archived: true, updatedAt: new Date() }).where(eq(teacherTasks.id, task.id))
    return { archived: true }
  }
  await db.delete(teacherTasks).where(eq(teacherTasks.id, task.id))
  return { deleted: true }
})
