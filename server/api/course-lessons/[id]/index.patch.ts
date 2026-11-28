import { eq } from 'drizzle-orm'
import { courseLessons, courses, lessonExercises } from '../../../database/schema'

// Changes a curriculum item (LESSON | QUIZ | ASSIGNMENT).
export default defineEventHandler(async (event) => {
  const { course, lesson } = await requireLessonTeacher(event, String(getRouterParam(event, 'id')))
  const set = await lessonValues((await readBody(event)) ?? {}, true, course.id, lesson)
  const [row] = await useDb().update(courseLessons).set({ ...set, updatedAt: new Date() }).where(eq(courseLessons.id, lesson.id)).returning()
  if (lesson.itemType === 'QUIZ' && set.title) {
    await useDb().update(lessonExercises).set({ title: set.title, updatedAt: new Date() }).where(eq(lessonExercises.lessonId, lesson.id))
  }
  await useDb().update(courses).set({ updatedAt: new Date() }).where(eq(courses.id, course.id))
  return { id: row!.id }
})
