import { eq } from 'drizzle-orm'
import { courseLessons, courses, lessonExercises } from '../../../database/schema'

// Updates an exercise's settings (and syncs parent QUIZ item title when applicable).
export default defineEventHandler(async (event) => {
  const { course, lesson, exercise } = await requireExerciseTeacher(event, String(getRouterParam(event, 'id')))
  const set = exerciseValues((await readBody(event)) ?? {}, true)
  const [row] = await useDb().update(lessonExercises).set({ ...set, updatedAt: new Date() }).where(eq(lessonExercises.id, exercise.id)).returning()
  if (lesson.itemType === 'QUIZ' && set.title) {
    await useDb().update(courseLessons).set({ title: set.title, updatedAt: new Date() }).where(eq(courseLessons.id, lesson.id))
  }
  await useDb().update(courses).set({ updatedAt: new Date() }).where(eq(courses.id, course.id))
  return row
})
