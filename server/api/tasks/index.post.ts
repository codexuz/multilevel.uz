import { teacherTasks } from '../../database/schema'

// A new task in my bank.
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const v = taskValues((await readBody(event)) ?? {}, false)
  const [task] = await useDb().insert(teacherTasks).values({ ...v, title: v.title!, response: v.response!, marking: v.marking!, teacherId: user.id }).returning()
  return task
})
