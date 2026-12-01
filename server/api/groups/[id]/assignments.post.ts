import { eq } from 'drizzle-orm'
import { assignmentPieces, assignments, classMembers, courseLessons, courses, lessonExercises, teacherTasks } from '../../../database/schema'

const SKILL_WORD: Record<string, string> = { LISTENING: 'Listening', READING: 'Reading', WRITING: 'Writing', SPEAKING: 'Speaking' }
const MAX_PIECES = 12

interface PieceBody { kind?: string, testId?: string, skill?: string, partNumber?: number | null, taskId?: string, exerciseId?: string }
type Piece = { kind: 'TEST' | 'TASK' | 'EXERCISE', testId: string | null, skill: string | null, partNumber: number | null, taskId: string | null, exerciseId: string | null, title: string, slug: string | null }

// Sets the class work: one or more pieces, each a whole skill of a test or one of its parts (from any
// published tests the teacher may set that match the group's exam), one of the teacher's tasks, or a
// quiz from one of their courses; with an optional due date and note. Each student hears of it on
// Telegram. ({ testId, skill, partNumber } sets one test piece.)
export default defineEventHandler(async (event) => {
  const { user, group } = await requireClassTeacher(event, String(getRouterParam(event, 'id')))
  const body = (await readBody<PieceBody & { pieces?: PieceBody[], dueAt?: string | null, note?: string }>(event)) ?? {}
  const asked = Array.isArray(body.pieces) && body.pieces.length ? body.pieces : [{ testId: body.testId, skill: body.skill, partNumber: body.partNumber }]
  if (asked.length > MAX_PIECES) throw createError({ statusCode: 400, message: `Set at most ${MAX_PIECES} pieces at once` })
  const groupExam = group.exam === 'IELTS' ? 'IELTS' : 'MULTILEVEL'

  const tests = new Map<string, Awaited<ReturnType<typeof loadTest>>>()
  const pieces: Piece[] = []
  const db = useDb()
  for (const raw of asked) {
    if (raw?.kind === 'TASK') {
      const [task] = /^[0-9a-f-]{36}$/i.test(String(raw.taskId)) ? await db.select().from(teacherTasks).where(eq(teacherTasks.id, String(raw.taskId))).limit(1) : []
      if (!task || (task.teacherId !== user.id && user.role !== 'admin') || task.archived) throw createError({ statusCode: 400, message: 'Pick one of your tasks' })
      if (task.exam && task.exam !== groupExam) throw createError({ statusCode: 400, message: `"${task.title}" is for ${task.exam === 'IELTS' ? 'IELTS' : 'CEFR'} groups` })
      if (!pieces.some(p => p.taskId === task.id)) pieces.push({ kind: 'TASK', testId: null, skill: null, partNumber: null, taskId: task.id, exerciseId: null, title: task.title, slug: null })
      continue
    }
    if (raw?.kind === 'EXERCISE') {
      const [q] = /^[0-9a-f-]{36}$/i.test(String(raw.exerciseId))
        ? await db.select({ id: lessonExercises.id, title: lessonExercises.title, type: lessonExercises.exerciseType, teacherId: courses.teacherId })
            .from(lessonExercises).innerJoin(courseLessons, eq(courseLessons.id, lessonExercises.lessonId)).innerJoin(courses, eq(courses.id, courseLessons.courseId))
            .where(eq(lessonExercises.id, String(raw.exerciseId))).limit(1)
        : []
      if (!q || q.type === 'SPEAKING' || (q.teacherId !== user.id && user.role !== 'admin')) throw createError({ statusCode: 400, message: 'Pick a quiz from one of your courses' })
      if (!pieces.some(p => p.exerciseId === q.id)) pieces.push({ kind: 'EXERCISE', testId: null, skill: null, partNumber: null, taskId: null, exerciseId: q.id, title: q.title, slug: null })
      continue
    }
    const skill = String(raw?.skill ?? '').toUpperCase()
    if (!SKILL_WORD[skill]) throw createError({ statusCode: 400, message: 'Pick a skill' })
    const testId = String(raw?.testId ?? '')
    let test = tests.get(testId)
    if (!test) {
      test = await loadTest({ id: testId }, { publishedOnly: true }).catch(() => null) as any
      if (!test || !(await canViewTest(user, test))) throw createError({ statusCode: 400, message: 'Pick a published test' })
      if (examOfTest(test) !== groupExam) throw createError({ statusCode: 400, message: `This group is for ${groupExam === 'IELTS' ? 'IELTS' : 'CEFR'} tests only` })
      tests.set(testId, test)
    }
    const section = test!.sections.find((s: any) => s.skill === skill && s.items?.length)
    if (!section) throw createError({ statusCode: 400, message: `"${test!.title}" has no ${SKILL_WORD[skill]} section` })
    const partNumber = raw?.partNumber ? Math.round(Number(raw.partNumber)) : null
    if (partNumber && !pickPart(section, partNumber)) throw createError({ statusCode: 400, message: `That part is not in "${test!.title}"` })
    // A Listening part with no recording of its own is heard only in the whole section.
    if (partNumber && silentParts(section).includes(partNumber)) throw createError({ statusCode: 400, message: `Listening Part ${partNumber} of "${test!.title}" has no recording of its own: set the whole Listening test instead` })
    // The same piece twice, or a part of a whole skill already set, adds nothing.
    if (pieces.some(p => p.testId === test!.id && p.skill === skill && (p.partNumber === partNumber || p.partNumber == null))) continue
    if (partNumber == null) {
      for (let i = pieces.length - 1; i >= 0; i--) if (pieces[i]!.testId === test!.id && pieces[i]!.skill === skill) pieces.splice(i, 1)
    }
    pieces.push({ kind: 'TEST', testId: test!.id, skill, partNumber, taskId: null, exerciseId: null, title: test!.title, slug: test!.slug })
  }
  if (!pieces.length) throw createError({ statusCode: 400, message: 'Pick what to set' })

  const dueAt = body.dueAt ? new Date(body.dueAt) : null
  if (dueAt && Number.isNaN(dueAt.getTime())) throw createError({ statusCode: 400, message: 'Pick a due date' })
  const note = String(body.note ?? '').trim().slice(0, 500) || null

  const first = pieces[0]!
  const firstTest = pieces.find(p => p.kind === 'TEST')
  const a = await db.transaction(async (tx) => {
    const [row] = await tx.insert(assignments).values({ groupId: group.id, testId: firstTest?.testId ?? null, skill: firstTest?.skill ?? null, partNumber: firstTest?.partNumber ?? null, dueAt, note, createdById: user.id }).returning()
    const made = await tx.insert(assignmentPieces).values(pieces.map((p, i) => ({ assignmentId: row!.id, position: i + 1, kind: p.kind, testId: p.testId, skill: p.skill, partNumber: p.partNumber, taskId: p.taskId, exerciseId: p.exerciseId }))).returning({ id: assignmentPieces.id })
    return { ...row!, firstPieceId: made[0]!.id }
  })

  const members = await db.select({ userId: classMembers.userId }).from(classMembers).where(eq(classMembers.groupId, group.id))
  // One piece opens it (a test, or the work page); several open the group, where each has its own start.
  const path = pieces.length > 1 ? `/groups/${group.id}` : first.kind === 'TEST' ? `/tests/${first.slug}/${first.skill!.toLowerCase()}${first.partNumber ? `?part=${first.partNumber}` : ''}` : `/work/${a.firstPieceId}`
  const listed = pieces.map(p => ({ kind: p.kind, skill: p.skill, partNumber: p.partNumber, test: { title: p.title }, title: p.title }))
  for (const m of members) {
    await notifyTelegram(m.userId, l => ({ text: MSG.newWork(l, group.name, MSG.workList(l, listed), dueAt, note), path, button: MSG.start[l] })).catch(() => false)
  }
  return { ...a, pieces: pieces.length }
})
