import { randomBytes } from 'node:crypto'
import { and, asc, eq, inArray, ne } from 'drizzle-orm'
import { courseLessons, courseModules, courses, exerciseQuestions, lessonExercises, tests, users } from '../database/schema'

/**
 * A course as one JSON file ("mockmee/course", version 1): its page (title, description, outcomes…),
 * its units in order, each unit's items (lessons, quizzes, assignments) with their content, and every
 * item's exercises and questions with their answer keys. Media are addresses, kept as they are.
 *
 * Importing makes a new course of the importer's: private and unpublished, whatever the file says.
 * Every value goes through the builder's own checks. What cannot come across is left out and listed in
 * the result's `skipped` (a practice task whose test is not published here, attachments stored elsewhere).
 * Not in the file: learners, attempts, online classes and drip dates (they belong to one run of a course).
 */

export const COURSE_FILE_FORMAT = 'mockmee/course'
export const COURSE_FILE_VERSION = 1

const LIMITS = { units: 200, items: 2000, exercises: 4000, questions: 20000 }

type Row<T> = T extends { $inferSelect: infer R } ? R : never
type QuestionRow = Row<typeof exerciseQuestions>
type ExerciseRow = Row<typeof lessonExercises>
type LessonRow = Row<typeof courseLessons>
type QuestionInsert = Partial<typeof exerciseQuestions.$inferInsert>
type ExercisePlan = { exRow: Partial<typeof lessonExercises.$inferInsert>, qRows: QuestionInsert[] }
type ItemPlan = { lessonRow: Partial<typeof courseLessons.$inferInsert>, exPlans: ExercisePlan[] }
type UnitPlan = { unitRow: Partial<typeof courseModules.$inferInsert>, itemPlans: ItemPlan[] }

const questionOut = (q: QuestionRow) => ({
  type: q.type,
  prompt: q.prompt,
  context: q.context,
  audioRef: q.audioRef,
  imageRef: q.imageRef,
  config: q.config,
  acceptedAnswers: q.acceptedAnswers,
  explanation: q.explanation,
  points: q.points
})

const exerciseOut = (e: ExerciseRow, questions: QuestionRow[]) => ({
  title: e.title,
  instructions: e.instructions,
  exerciseType: e.exerciseType,
  passingScore: e.passingScore,
  timeLimitSeconds: e.timeLimitSeconds,
  maxAttempts: e.maxAttempts,
  questionOrder: e.questionOrder,
  maxQuestions: e.maxQuestions,
  questionLayout: e.questionLayout,
  allowCheckButton: e.allowCheckButton,
  answerShowing: e.answerShowing,
  requiredForCompletion: e.requiredForCompletion,
  questions: questions.map(questionOut)
})

/** A course and all of its content, as a file. */
export async function exportCourse(courseId: string) {
  const db = useDb()
  const [c] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1)
  if (!c) throw createError({ statusCode: 404, message: 'Course not found' })
  const { modules, lessons } = await loadOrderedCurriculum(c.id)
  const lessonIds = lessons.map(l => l.id)
  // The removed speaking studio's prompt sets (type SPEAKING) are not part of a course any more.
  const exercises = lessonIds.length
    ? await db.select().from(lessonExercises).where(and(inArray(lessonExercises.lessonId, lessonIds), ne(lessonExercises.exerciseType, 'SPEAKING')))
        .orderBy(asc(lessonExercises.position), asc(lessonExercises.createdAt))
    : []
  const questions = exercises.length
    ? await db.select().from(exerciseQuestions).where(inArray(exerciseQuestions.exerciseId, exercises.map(e => e.id)))
        .orderBy(asc(exerciseQuestions.position), asc(exerciseQuestions.createdAt))
    : []
  const testIds = [...new Set(lessons.map(l => l.taskTestId).filter((x): x is string => !!x))]
  const testRows = testIds.length ? await db.select({ id: tests.id, slug: tests.slug, title: tests.title }).from(tests).where(inArray(tests.id, testIds)) : []
  const [author] = await db.select({ name: users.name }).from(users).where(eq(users.id, c.teacherId)).limit(1)

  const itemOut = (l: LessonRow) => {
    const t = testRows.find(x => x.id === l.taskTestId)
    return {
      type: l.itemType || 'LESSON',
      title: l.title,
      summary: l.summary,
      durationMinutes: l.durationMinutes,
      body: l.body,
      videoUrl: l.videoUrl,
      audioUrl: l.audioUrl,
      files: l.files,
      // The practice task, by the test's address (matched on import to a published test of the same address).
      task: t && l.taskSkill ? { testSlug: t.slug, testTitle: t.title, skill: l.taskSkill, partNumber: l.taskPartNumber } : null,
      assignmentConfig: l.assignmentConfig ?? null,
      exercises: exercises.filter(e => e.lessonId === l.id).map(e => exerciseOut(e, questions.filter(q => q.exerciseId === e.id)))
    }
  }
  const units = modules.map(m => ({
    title: m.title,
    description: m.description,
    dripMode: m.dripMode,
    items: lessons.filter(l => l.moduleId === m.id).map(itemOut)
  }))
  const loose = lessons.filter(l => !l.moduleId || !modules.some(m => m.id === l.moduleId))
  if (loose.length) units.push({ title: 'More lessons', description: null, dripMode: null, items: loose.map(itemOut) })

  return {
    format: COURSE_FILE_FORMAT,
    version: COURSE_FILE_VERSION,
    exportedAt: new Date().toISOString(),
    source: { title: c.title, slug: c.slug, author: author?.name ?? null },
    course: {
      title: c.title,
      summary: c.summary,
      coverUrl: c.coverUrl,
      description: c.description,
      introVideoUrl: c.introVideoUrl,
      outcomes: c.outcomes,
      requirements: c.requirements,
      audience: c.audience,
      exam: c.exam,
      level: c.level,
      dripMode: c.dripMode,
      passingScore: c.passingScore
    },
    units
  }
}

/** The file's name for a course: its address and the date. */
export const courseFileName = (slug: string) => `${slug}-${new Date().toISOString().slice(0, 10)}.course.json`

const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
const arr = (v: unknown) => (Array.isArray(v) ? v : [])

/** Reads a course file into a new private, unpublished course of `userId`'s. */
export async function importCourse(file: unknown, userId: string) {
  if (!isObject(file) || file.format !== COURSE_FILE_FORMAT) {
    throw createError({ statusCode: 400, message: 'This is not a course file (format "mockmee/course")' })
  }
  if (Number(file.version) > COURSE_FILE_VERSION) {
    throw createError({ statusCode: 400, message: 'This course file is from a newer version of the site' })
  }
  if (!isObject(file.course)) throw createError({ statusCode: 400, message: 'The file has no course in it' })
  const units = arr(file.units).filter(isObject)
  const items = units.flatMap(u => arr(u.items).filter(isObject))
  const exercises = items.flatMap(i => arr(i.exercises).filter(isObject))
  const questions = exercises.flatMap(e => arr(e.questions).filter(isObject))
  if (units.length > LIMITS.units || items.length > LIMITS.items || exercises.length > LIMITS.exercises || questions.length > LIMITS.questions) {
    throw createError({ statusCode: 413, message: 'This course is too big to import' })
  }

  // Everything is checked before anything is written: a bad file changes nothing.
  const at = (where: string, fn: () => any) => {
    try {
      return fn()
    } catch (e: any) {
      throw createError({ statusCode: 400, message: `${where}: ${e?.data?.message ?? e?.message ?? 'not valid'}` })
    }
  }
  const atAsync = async (where: string, fn: () => Promise<any>) => {
    try {
      return await fn()
    } catch (e: any) {
      throw createError({ statusCode: 400, message: `${where}: ${e?.data?.message ?? e?.message ?? 'not valid'}` })
    }
  }
  const skipped: string[] = []
  const src = file.course
  const courseRow = at('Course', () => courseValues({
    title: src.title, summary: src.summary, coverUrl: src.coverUrl, description: src.description, introVideoUrl: src.introVideoUrl,
    outcomes: src.outcomes, requirements: src.requirements, audience: src.audience, exam: src.exam, level: src.level,
    dripMode: src.dripMode ?? undefined, passingScore: src.passingScore ?? undefined
  }, false))

  const plan: UnitPlan[] = []
  for (const [ui, u] of units.entries()) {
    const unitName = `Unit ${ui + 1}`
    const unitRow = at(unitName, () => moduleValues({ title: u.title, description: u.description, dripMode: u.dripMode ?? null }, false))
    const itemPlans: ItemPlan[] = []
    for (const [ii, it] of arr(u.items).filter(isObject).entries()) {
      const where = `${unitName}, item ${ii + 1} ("${String(it.title ?? '').slice(0, 60)}")`
      // Attachments must be files stored here; others are left out.
      const files = arr(it.files).filter((f: any) => s3KeyFromUrl(String(f?.url ?? ''))?.startsWith('courses/'))
      if (files.length < arr(it.files).length) skipped.push(`${where}: ${arr(it.files).length - files.length} attachment(s) stored elsewhere`)
      // The practice task: the published test with the same address here, if there is one.
      let task: { testId: string, skill: string, partNumber: number | null } | null = null
      if (isObject(it.task) && it.task.testSlug) {
        const [t] = await useDb().select({ id: tests.id }).from(tests).where(eq(tests.slug, String(it.task.testSlug))).limit(1)
        if (t) task = { testId: t.id, skill: String(it.task.skill ?? ''), partNumber: it.task.partNumber ?? null }
        else skipped.push(`${where}: practice task (test "${it.task.testTitle ?? it.task.testSlug}" is not on this site)`)
      }
      let lessonRow
      try {
        lessonRow = await lessonValues({
          itemType: it.type, title: it.title, summary: it.summary, durationMinutes: it.durationMinutes, body: it.body,
          videoUrl: it.videoUrl, audioUrl: it.audioUrl, files, assignmentConfig: it.assignmentConfig ?? undefined,
          ...(task ? { task } : {})
        }, false)
      } catch (e: any) {
        // A task that does not check out (unpublished, a part not in the test) is dropped, not fatal.
        if (task) {
          skipped.push(`${where}: practice task (${e?.data?.message ?? e?.message})`)
          lessonRow = await atAsync(where, () => lessonValues({
            itemType: it.type, title: it.title, summary: it.summary, durationMinutes: it.durationMinutes, body: it.body,
            videoUrl: it.videoUrl, audioUrl: it.audioUrl, files, assignmentConfig: it.assignmentConfig ?? undefined
          }, false))
        } else {
          throw createError({ statusCode: 400, message: `${where}: ${e?.data?.message ?? e?.message ?? 'not valid'}` })
        }
      }
      const exPlans: ExercisePlan[] = []
      for (const [ei, ex] of arr(it.exercises).filter(isObject).entries()) {
        const exWhere = `${where}, exercise ${ei + 1}`
        if (String(ex.exerciseType).toUpperCase() === 'SPEAKING') {
          skipped.push(`${exWhere}: speaking studio prompts (removed)`)
          continue
        }
        const exRow = at(exWhere, () => exerciseValues({
          title: ex.title, instructions: ex.instructions, exerciseType: ex.exerciseType ?? 'QUIZ', passingScore: ex.passingScore,
          timeLimitSeconds: ex.timeLimitSeconds, maxAttempts: ex.maxAttempts, questionOrder: ex.questionOrder ?? 'FIXED',
          maxQuestions: ex.maxQuestions, questionLayout: ex.questionLayout ?? 'FULL_PAGE', allowCheckButton: ex.allowCheckButton,
          answerShowing: ex.answerShowing ?? 'AFTER_SUBMIT', requiredForCompletion: ex.requiredForCompletion
        }, false))
        const qRows: QuestionInsert[] = arr(ex.questions).filter(isObject).map((q, qi) => at(`${exWhere}, question ${qi + 1}`, () => questionValues({
          type: q.type, prompt: q.prompt ?? '', context: q.context ?? null, audioRef: q.audioRef ?? null, imageRef: q.imageRef ?? null,
          config: q.config ?? {}, acceptedAnswers: q.acceptedAnswers ?? [], explanation: q.explanation ?? null, points: q.points ?? 1
        }, false)))
        exPlans.push({ exRow, qRows })
      }
      // A quiz item is its quiz: one with none in the file gets an empty one, as the builder makes.
      if (lessonRow.itemType === 'QUIZ' && !exPlans.length) {
        exPlans.push({ exRow: exerciseValues({ title: lessonRow.title, exerciseType: 'QUIZ', passingScore: courseRow.passingScore ?? 70, requiredForCompletion: true }, false), qRows: [] })
      }
      itemPlans.push({ lessonRow, exPlans })
    }
    plan.push({ unitRow, itemPlans })
  }

  const created = await useDb().transaction(async (tx) => {
    const [u] = await tx.select({ mockOnly: users.mockOnly }).from(users).where(eq(users.id, userId)).limit(1)
    if (!u || u.mockOnly) throw createError({ statusCode: 403, message: 'This account cannot make courses' })
    await raiseToTeacher(tx, userId)
    const slug = `${slugify(courseRow.title!).replace(/-+$/, '').slice(0, 60) || 'course'}-${randomBytes(3).toString('hex')}`
    const [c] = await tx.insert(courses).values({ ...courseRow, title: courseRow.title!, teacherId: userId, slug, visibility: 'PRIVATE', published: false }).returning()
    let position = 0
    let counts = { units: 0, items: 0, exercises: 0, questions: 0 }
    for (const [ui, p] of plan.entries()) {
      const [m] = await tx.insert(courseModules).values({ ...p.unitRow, title: p.unitRow.title!, courseId: c!.id, position: ui + 1 }).returning({ id: courseModules.id })
      counts.units++
      for (const ip of p.itemPlans) {
        const [l] = await tx.insert(courseLessons).values({ ...ip.lessonRow, title: ip.lessonRow.title!, courseId: c!.id, moduleId: m!.id, position: ++position }).returning({ id: courseLessons.id })
        counts.items++
        for (const [ei, ep] of ip.exPlans.entries()) {
          const [e] = await tx.insert(lessonExercises).values({ ...ep.exRow, title: ep.exRow.title!, lessonId: l!.id, position: ei + 1 }).returning({ id: lessonExercises.id })
          counts.exercises++
          if (ep.qRows.length) {
            await tx.insert(exerciseQuestions).values(ep.qRows.map((q, qi) => ({ ...q, type: q.type!, exerciseId: e!.id, position: qi + 1 })))
            counts.questions += ep.qRows.length
          }
        }
      }
    }
    // A course with no units still gets the builder's starter unit.
    if (!plan.length) {
      await tx.insert(courseModules).values({ courseId: c!.id, position: 1, title: 'Unit 1: Getting Started' })
      counts = { ...counts, units: 1 }
    }
    return { course: c!, counts }
  })

  return { id: created.course.id, slug: created.course.slug, title: created.course.title, ...created.counts, skipped }
}
