import { eq } from 'drizzle-orm'
import { teacherTasks } from '../../database/schema'

// Changes one of my tasks (or archives it: { archived: true }). Work already set uses the new version.
export default defineEventHandler(async (event) => {
  const { task } = await requireTaskOwner(event, String(getRouterParam(event, 'id')))
  const body = (await readBody(event)) ?? {}
  const v = taskValues({ ...body, response: body.response ?? (body.marking ? task.response : undefined) }, true)
  const set = { ...v, ...(body.archived !== undefined ? { archived: !!body.archived } : {}), updatedAt: new Date() }
  const [row] = await useDb().update(teacherTasks).set(set).where(eq(teacherTasks.id, task.id)).returning()
  return row
})
