import { and, eq, inArray, ne } from 'drizzle-orm'
import { courseAssignmentSubmissions, exerciseAttempts, lessonExercises, lessonProgress } from '../../../database/schema'

// Marks a curriculum item done (verifies enrollment, content drip unlock, and required exercises/assignments passed).
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const lesson = await findLesson(String(getRouterParam(event, 'id')))
  const course = await findCourse(lesson.courseId)
  const access = await accessTo(user, course)
  if (!access.learn || access.teaches) throw createError({ statusCode: 403, message: 'Enroll in the course first' })

  const db = useDb()
  const { modules, lessons } = await loadOrderedCurriculum(course.id)
  const doneRows = lessons.length
    ? await db.select({ id: lessonProgress.lessonId }).from(lessonProgress).where(and(eq(lessonProgress.userId, user.id), inArray(lessonProgress.lessonId, lessons.map(l => l.id))))
    : []
  const drip = evaluateCourseDrip(course, modules, lessons, new Set(doneRows.map(r => r.id)), false).get(lesson.id)
  if (drip?.locked) throw createError({ statusCode: 403, message: 'This item is locked by content drip' })

  if (lesson.itemType === 'ASSIGNMENT') {
    const cfg = configOfAssignment(lesson)
    if (cfg.requiredForCompletion) {
      const subs = await db.select({ passed: courseAssignmentSubmissions.passed }).from(courseAssignmentSubmissions)
        .where(and(eq(courseAssignmentSubmissions.lessonId, lesson.id), eq(courseAssignmentSubmissions.userId, user.id)))
      const ok = cfg.passPoints === 0 ? subs.length > 0 : subs.some(s => s.passed)
      if (!ok) {
        throw createError({ statusCode: 400, message: cfg.passPoints === 0 ? 'Submit this assignment before marking it complete' : 'Pass this assignment before marking it complete' })
      }
    }
  }

  // Every required exercise passed (the removed speaking studio's prompt sets no longer count).
  const required = await db.select({ id: lessonExercises.id }).from(lessonExercises)
    .where(and(eq(lessonExercises.lessonId, lesson.id), eq(lessonExercises.requiredForCompletion, true), ne(lessonExercises.exerciseType, 'SPEAKING')))
  if (required.length) {
    const passed = await db.selectDistinct({ exerciseId: exerciseAttempts.exerciseId }).from(exerciseAttempts)
      .where(and(eq(exerciseAttempts.userId, user.id), eq(exerciseAttempts.passed, true), inArray(exerciseAttempts.exerciseId, required.map(r => r.id))))
    if (passed.length < required.length) {
      throw createError({ statusCode: 400, message: 'Pass all required quizzes in this item before marking it complete' })
    }
  }

  await db.insert(lessonProgress).values({ lessonId: lesson.id, userId: user.id }).onConflictDoNothing()
  const xpGained = await awardXpQuietly(user.id, 'lesson', XP.lesson, `lesson:${lesson.id}`)
  return { done: true, xpGained }
})
