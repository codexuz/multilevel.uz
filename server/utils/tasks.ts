import type { H3Event } from 'h3'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { assignmentPieces, assignments, classGroups, classMembers, courseLessons, courses, lessonExercises, taskSubmissions, teacherTasks, users } from '../database/schema'
import type { TaskAttachment, TaskMarking, TaskRecording, TaskResponse } from '../../shared/utils/tasks'

/**
 * Teacher tasks (shared/utils/tasks.ts) and the work students do for them: a teacher's task bank, a
 * student's view of a piece of work (a task or a course quiz set for their group), handing a task in,
 * and the teacher's marking (confirming or changing the AI's mark, or returning it for a redo).
 */

type Task = typeof teacherTasks.$inferSelect
const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)
const int = (v: unknown, lo: number, hi: number, fallback: number | null) => {
  if (v === null || v === '' || v === undefined) return fallback
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback
}
const pick = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? v as T : fallback)

/** Files that are ours (uploaded for courses or hand-ins), as { name, url, size, type }. */
function ourFiles(v: unknown, prefixes: string[], max: number): TaskAttachment[] {
  return (Array.isArray(v) ? v : []).slice(0, max).map((f: any) => ({
    name: text(f?.name, 160) || 'File', url: String(f?.url ?? ''), size: Number.isFinite(Number(f?.size)) ? Math.round(Number(f.size)) : null, type: f?.type ? text(f.type, 80) : null
  })).filter(f => prefixes.some(p => s3KeyFromUrl(f.url)?.startsWith(p)))
}

/** A task's fields from the editor, checked (with the defaults for what is missing). */
export function taskValues(body: Record<string, any>, partial = false) {
  const out: Partial<typeof teacherTasks.$inferInsert> = {}
  if (body.title !== undefined || !partial) {
    const title = text(body.title, 160)
    if (!title) throw createError({ statusCode: 400, message: 'Give the task a title' })
    out.title = title
  }
  if (body.exam !== undefined) out.exam = isExam(body.exam) ? body.exam : null
  if (body.instructions !== undefined) out.instructions = sanitizeRichText(String(body.instructions ?? '')).slice(0, 50_000) || null
  if (body.attachments !== undefined) out.attachments = ourFiles(body.attachments, ['courses/'], 10)
  if (body.response !== undefined || !partial) {
    const r = (body.response ?? {}) as Partial<TaskResponse>
    const d = DEFAULT_RESPONSE
    const response: TaskResponse = {
      text: { on: !!(r.text?.on ?? d.text.on), minWords: int(r.text?.minWords, 1, 2000, null), maxWords: int(r.text?.maxWords, 1, 5000, null) },
      voice: {
        on: !!(r.voice?.on ?? d.voice.on),
        prompts: (Array.isArray(r.voice?.prompts) ? r.voice!.prompts : []).slice(0, 8).map(p => text(p, 400)),
        maxSeconds: int(r.voice?.maxSeconds, 10, 600, d.voice.maxSeconds)!,
        prepSeconds: int(r.voice?.prepSeconds, 0, 300, null)
      },
      files: { on: !!(r.files?.on ?? d.files.on), maxFiles: int(r.files?.maxFiles, 1, 10, d.files.maxFiles)!, maxSizeMb: int(r.files?.maxSizeMb, 1, 50, d.files.maxSizeMb)!, kinds: pick(r.files?.kinds, FILE_KINDS, 'ANY') }
    }
    if (response.text.minWords && response.text.maxWords && response.text.maxWords < response.text.minWords) throw createError({ statusCode: 400, message: 'The most words must be more than the fewest' })
    if (!response.text.on && !response.voice.on && !response.files.on) throw createError({ statusCode: 400, message: 'Choose what students hand in: text, voice or files' })
    out.response = response
  }
  if (body.marking !== undefined || !partial) {
    const m = (body.marking ?? {}) as Partial<TaskMarking>
    const d = DEFAULT_MARKING
    const marking: TaskMarking = {
      mode: pick(m.mode, MARKING_MODES, d.mode),
      rubric: pick(m.rubric, RUBRICS, d.rubric),
      criteria: (Array.isArray(m.criteria) ? m.criteria : []).slice(0, 8).map(c => ({ name: text(c?.name, 60), description: text(c?.description, 300), weight: int(c?.weight, 1, 10, 1)! })).filter(c => c.name),
      keyPoints: (Array.isArray(m.keyPoints) ? m.keyPoints : []).slice(0, 12).map(k => text(k, 300)).filter(Boolean),
      modelAnswer: text(m.modelAnswer, 6000),
      scale: pick(m.scale, SCALES, d.scale),
      passMark: int(m.passMark, 0, 100, d.passMark)!,
      showAi: pick(m.showAi, AI_VISIBILITY, d.showAi),
      readPhotos: !!m.readPhotos,
      resubmissions: m.resubmissions === null ? null : int(m.resubmissions, 0, 20, d.resubmissions),
      allowLate: m.allowLate === undefined ? d.allowLate : !!m.allowLate
    }
    // Speaking is marked from recordings; the writing examiners from text (or photos).
    const response = (out.response ?? body.response) as TaskResponse | undefined
    if (marking.mode !== 'TEACHER_ONLY' && response) {
      if (marking.rubric === 'SPEAKING' && !response.voice?.on) throw createError({ statusCode: 400, message: 'Speaking is marked from recordings: turn on voice answers' })
      if (rubricWritingTask(marking.rubric) && !response.text?.on && !(response.files?.on && marking.readPhotos)) throw createError({ statusCode: 400, message: 'Writing is marked from text: turn on text answers (or files with "read photos")' })
      if (marking.rubric === 'CUSTOM' && !marking.criteria.length) throw createError({ statusCode: 400, message: 'Add at least one criterion for the AI' })
    }
    out.marking = marking
  }
  return out
}

export async function requireTaskOwner(event: H3Event, id: string) {
  const user = await requireTeacher(event)
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 404, message: 'Task not found' })
  const [task] = await useDb().select().from(teacherTasks).where(eq(teacherTasks.id, id)).limit(1)
  if (!task || (task.teacherId !== user.id && user.role !== 'admin')) throw createError({ statusCode: 404, message: 'Task not found' })
  return { user, task }
}

/** A task as the teacher's bank lists it, with how often it is set and handed in. */
export async function teacherTaskList(teacherId: string, archived = false) {
  const db = useDb()
  const rows = await db.select().from(teacherTasks).where(and(eq(teacherTasks.teacherId, teacherId), eq(teacherTasks.archived, archived))).orderBy(desc(teacherTasks.updatedAt)).limit(300)
  if (!rows.length) return []
  const ids = rows.map(r => r.id)
  const [uses, handIns] = await Promise.all([
    db.select({ id: assignmentPieces.taskId, n: sql<number>`count(*)::int` }).from(assignmentPieces).where(inArray(assignmentPieces.taskId, ids)).groupBy(assignmentPieces.taskId),
    db.select({ id: taskSubmissions.taskId, n: sql<number>`count(*)::int` }).from(taskSubmissions).where(inArray(taskSubmissions.taskId, ids)).groupBy(taskSubmissions.taskId)
  ])
  return rows.map(r => ({ ...r, uses: uses.find(u => u.id === r.id)?.n ?? 0, handIns: handIns.find(u => u.id === r.id)?.n ?? 0 }))
}

/** The teacher's courses' quizzes, by course and lesson, to set as homework. */
export async function teacherQuizzes(user: { id: string, role: string }) {
  const db = useDb()
  const rows = await db.select({ courseId: courses.id, course: courses.title, lessonId: courseLessons.id, lesson: courseLessons.title, lessonPos: courseLessons.position, id: lessonExercises.id, title: lessonExercises.title, type: lessonExercises.exerciseType, pos: lessonExercises.position })
    .from(lessonExercises).innerJoin(courseLessons, eq(courseLessons.id, lessonExercises.lessonId)).innerJoin(courses, eq(courses.id, courseLessons.courseId))
    .where(and(eq(courses.teacherId, user.id), sql`${lessonExercises.exerciseType} <> 'SPEAKING'`))
    .orderBy(courses.title, courseLessons.position, lessonExercises.position).limit(2000)
  return rows
}

// ---------- a student's work ----------

/** A piece of work set for one of my groups (a task or a quiz), or 404. */
export async function requireMyPiece(userId: string, pieceId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(pieceId)) throw createError({ statusCode: 404, message: 'Work not found' })
  const db = useDb()
  const [row] = await db.select({ piece: assignmentPieces, a: assignments, group: classGroups })
    .from(assignmentPieces)
    .innerJoin(assignments, eq(assignments.id, assignmentPieces.assignmentId))
    .innerJoin(classGroups, eq(classGroups.id, assignments.groupId))
    .innerJoin(classMembers, and(eq(classMembers.groupId, classGroups.id), eq(classMembers.userId, userId)))
    .where(eq(assignmentPieces.id, pieceId)).limit(1)
  if (!row) throw createError({ statusCode: 404, message: 'Work not found' })
  return row
}

/** Whether this user may do this quiz because it is set for one of their groups. */
export async function quizSetForMe(userId: string, exerciseId: string) {
  const [row] = await useDb().select({ id: assignmentPieces.id }).from(assignmentPieces)
    .innerJoin(assignments, eq(assignments.id, assignmentPieces.assignmentId))
    .innerJoin(classMembers, and(eq(classMembers.groupId, assignments.groupId), eq(classMembers.userId, userId)))
    .where(eq(assignmentPieces.exerciseId, exerciseId)).limit(1)
  return !!row
}

/** A task as its student sees it: what the teacher keeps (key points, model answer, criteria wording) left out. */
export function taskForStudent(task: Task) {
  const m = task.marking as TaskMarking
  return {
    id: task.id, title: task.title, exam: task.exam, instructions: task.instructions, attachments: task.attachments as TaskAttachment[], response: task.response as TaskResponse,
    marking: { mode: m.mode, scale: m.scale, passMark: m.passMark, showAi: m.showAi, resubmissions: m.resubmissions, allowLate: m.allowLate, criteria: m.rubric === 'CUSTOM' ? m.criteria.map(c => ({ name: c.name, description: c.description, weight: c.weight })) : [] }
  }
}

/** A hand-in as its student sees it: the AI's review only when the task lets them. */
export function submissionForStudent(sub: typeof taskSubmissions.$inferSelect, marking: TaskMarking) {
  const showAi = aiVisibleToStudent(marking, sub.status)
  return {
    id: sub.id, attemptNumber: sub.attemptNumber, text: sub.text, recordings: sub.recordings as TaskRecording[], files: sub.files as TaskAttachment[],
    status: sub.status, late: sub.late, submittedAt: sub.submittedAt,
    finalPercent: sub.status === 'MARKED' ? sub.finalPercent : null,
    teacherComment: sub.status === 'MARKED' || sub.status === 'RETURNED' ? sub.teacherComment : null,
    ai: showAi ? sub.ai : null
  }
}

/** Whether a student may hand a task in now, and if not, why. */
export function canHandIn(task: Task, a: { dueAt: Date | null }, mine: { status: string }[]) {
  const m = task.marking as TaskMarking
  const late = !!a.dueAt && a.dueAt.getTime() < Date.now()
  if (late && !m.allowLate) return { ok: false, late, reason: 'The due date has passed' }
  const latest = mine[0]
  if (!latest || latest.status === 'RETURNED') return { ok: true, late, reason: null }
  if (latest.status === 'MARKING') return { ok: false, late, reason: 'Your last hand-in is being marked' }
  const counted = mine.filter(s => s.status !== 'RETURNED').length
  if (m.resubmissions !== null && counted > m.resubmissions) return { ok: false, late, reason: 'You have handed it in the times allowed' }
  return { ok: true, late, reason: null }
}

/** Hands a task in: checks the answer against the task, stores it, and starts the AI's marking. */
export async function handInTask(userId: string, pieceId: string, body: Record<string, any>) {
  const { piece, a } = await requireMyPiece(userId, pieceId)
  if (piece.kind !== 'TASK' || !piece.taskId) throw createError({ statusCode: 400, message: 'This piece is not a task' })
  const db = useDb()
  const [task] = await db.select().from(teacherTasks).where(eq(teacherTasks.id, piece.taskId)).limit(1)
  if (!task) throw createError({ statusCode: 404, message: 'Task not found' })
  const mine = await db.select({ status: taskSubmissions.status }).from(taskSubmissions).where(and(eq(taskSubmissions.pieceId, pieceId), eq(taskSubmissions.userId, userId))).orderBy(desc(taskSubmissions.submittedAt))
  const can = canHandIn(task, a, mine)
  if (!can.ok) throw createError({ statusCode: 409, message: can.reason ?? 'Not now' })
  const r = task.response as TaskResponse
  const typed = r.text.on ? String(body.text ?? '').trim().slice(0, 30_000) : ''
  const words = countWords(typed)
  if (r.text.on && r.text.maxWords && words > r.text.maxWords * 1.5) throw createError({ statusCode: 400, message: `Write at most about ${r.text.maxWords} words` })
  const prompts = r.voice.prompts.length ? r.voice.prompts : ['']
  const recordings: TaskRecording[] = r.voice.on
    ? (Array.isArray(body.recordings) ? body.recordings : []).slice(0, prompts.length).map((x: any, i: number) => ({
        prompt: prompts[i] ?? '', audioUrl: String(x?.audioUrl ?? ''), durationSeconds: Number.isFinite(Number(x?.durationSeconds)) ? Math.round(Number(x.durationSeconds)) : null
      })).filter((x: TaskRecording) => s3KeyFromUrl(x.audioUrl)?.startsWith(`recordings/${userId}/`))
    : []
  const files = r.files.on ? ourFiles(body.files, [`courses/submissions/${userId}/`], r.files.maxFiles) : []
  if (files.some(f => f.size && f.size > r.files.maxSizeMb * 1024 * 1024)) throw createError({ statusCode: 400, message: `A file is bigger than ${r.files.maxSizeMb} MB` })
  if (r.files.on && r.files.kinds === 'IMAGES' && files.some(f => f.type && !f.type.startsWith('image/'))) throw createError({ statusCode: 400, message: 'Upload pictures only' })
  if (!typed && !recordings.length && !files.length) throw createError({ statusCode: 400, message: 'Write, record or upload your answer first' })
  const [sub] = await db.insert(taskSubmissions).values({
    pieceId, taskId: task.id, userId, attemptNumber: mine.length + 1, text: typed || null, recordings, files, late: can.late,
    status: (task.marking as TaskMarking).mode === 'TEACHER_ONLY' ? 'SUBMITTED' : 'MARKING'
  }).returning()
  // The AI marks it in the background; the page asks again until it is done.
  if ((task.marking as TaskMarking).mode !== 'TEACHER_ONLY') void markTaskSubmission(sub!.id)
  await awardXpQuietly(userId, 'lesson', XP.lesson, `task:${pieceId}`)
  return submissionForStudent(sub!, task.marking as TaskMarking)
}

/** The student's work page: the piece, its group and due date, and the task (and my hand-ins) or the quiz. */
export async function workForStudent(userId: string, pieceId: string) {
  const { piece, a, group } = await requireMyPiece(userId, pieceId)
  const db = useDb()
  const base = { id: piece.id, kind: piece.kind, group: { id: group.id, name: group.name }, dueAt: a.dueAt, note: a.note }
  if (piece.kind === 'EXERCISE' && piece.exerciseId) {
    const [q] = await db.select({ id: lessonExercises.id, title: lessonExercises.title, course: courses.title }).from(lessonExercises)
      .innerJoin(courseLessons, eq(courseLessons.id, lessonExercises.lessonId)).innerJoin(courses, eq(courses.id, courseLessons.courseId))
      .where(eq(lessonExercises.id, piece.exerciseId)).limit(1)
    if (!q) throw createError({ statusCode: 404, message: 'This quiz was removed' })
    return { ...base, quiz: q, task: null, submissions: [], canHandIn: null }
  }
  if (piece.kind !== 'TASK' || !piece.taskId) throw createError({ statusCode: 404, message: 'Work not found' })
  const [task] = await db.select().from(teacherTasks).where(eq(teacherTasks.id, piece.taskId)).limit(1)
  if (!task) throw createError({ statusCode: 404, message: 'This task was removed' })
  const subs = await db.select().from(taskSubmissions).where(and(eq(taskSubmissions.pieceId, pieceId), eq(taskSubmissions.userId, userId))).orderBy(desc(taskSubmissions.submittedAt))
  return {
    ...base, quiz: null,
    task: taskForStudent(task),
    submissions: subs.map(s => submissionForStudent(s, task.marking as TaskMarking)),
    canHandIn: canHandIn(task, a, subs)
  }
}

// ---------- the teacher's marking ----------

/** A hand-in, for the teacher of its group (or an admin), with its task, piece and student. */
export async function requireSubmissionTeacher(event: H3Event, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 404, message: 'Hand-in not found' })
  const [row] = await useDb().select({ sub: taskSubmissions, task: teacherTasks, groupId: assignments.groupId, dueAt: assignments.dueAt, student: users.name, handle: users.telegramUsername, avatarUrl: users.avatarUrl })
    .from(taskSubmissions)
    .innerJoin(teacherTasks, eq(teacherTasks.id, taskSubmissions.taskId))
    .innerJoin(assignmentPieces, eq(assignmentPieces.id, taskSubmissions.pieceId))
    .innerJoin(assignments, eq(assignments.id, assignmentPieces.assignmentId))
    .innerJoin(users, eq(users.id, taskSubmissions.userId))
    .where(eq(taskSubmissions.id, id)).limit(1)
  if (!row) throw createError({ statusCode: 404, message: 'Hand-in not found' })
  const { user, group } = await requireClassTeacher(event, row.groupId)
  return { ...row, user, group }
}

/** A hand-in as the teacher reviews it: everything, the AI's review included. */
export const submissionForTeacher = (r: Awaited<ReturnType<typeof requireSubmissionTeacher>> | { sub: typeof taskSubmissions.$inferSelect, student: string | null, handle: string | null, avatarUrl: string | null }) => ({
  ...r.sub,
  student: { id: r.sub.userId, name: r.student || (r.handle ? `@${r.handle}` : 'Student'), avatarUrl: r.avatarUrl }
})

/** The teacher's mark (on the task's scale) and comment, or a return for a redo. */
export async function markHandIn(event: H3Event, id: string, body: { action?: string, mark?: number | null, comment?: string | null }) {
  const r = await requireSubmissionTeacher(event, id)
  const marking = r.task.marking as TaskMarking
  const comment = text(body.comment, 3000) || null
  const db = useDb()
  if (body.action === 'RETURN') {
    if (r.sub.status === 'MARKING') throw createError({ statusCode: 409, message: 'Wait for the AI to finish' })
    await db.update(taskSubmissions).set({ status: 'RETURNED', teacherComment: comment, markedById: r.user.id, markedAt: new Date(), updatedAt: new Date() }).where(eq(taskSubmissions.id, id))
    await tellStudent(id, 'RETURNED').catch(() => {})
  } else {
    const value = Number(body.mark)
    if (body.mark == null || !Number.isFinite(value)) throw createError({ statusCode: 400, message: 'Give a mark' })
    const percent = markToPercent(value, marking.scale)
    await db.update(taskSubmissions).set({ status: 'MARKED', teacherPercent: percent, finalPercent: percent, teacherComment: comment, markedById: r.user.id, markedAt: new Date(), updatedAt: new Date() }).where(eq(taskSubmissions.id, id))
    await tellStudent(id, 'MARKED').catch(() => {})
  }
  const [sub] = await db.select().from(taskSubmissions).where(eq(taskSubmissions.id, id)).limit(1)
  return submissionForTeacher({ ...r, sub: sub! })
}

/** Hand-ins waiting for this teacher across their groups (or one group), oldest first. */
export async function toMark(teacherId: string, opts: { groupId?: string, pieceId?: string } = {}) {
  const db = useDb()
  const rows = await db.select({ sub: taskSubmissions, task: teacherTasks.title, marking: teacherTasks.marking, group: classGroups.name, groupId: classGroups.id, dueAt: assignments.dueAt, student: users.name, handle: users.telegramUsername, avatarUrl: users.avatarUrl })
    .from(taskSubmissions)
    .innerJoin(teacherTasks, eq(teacherTasks.id, taskSubmissions.taskId))
    .innerJoin(assignmentPieces, eq(assignmentPieces.id, taskSubmissions.pieceId))
    .innerJoin(assignments, eq(assignments.id, assignmentPieces.assignmentId))
    .innerJoin(classGroups, eq(classGroups.id, assignments.groupId))
    .innerJoin(users, eq(users.id, taskSubmissions.userId))
    .where(and(eq(classGroups.teacherId, teacherId), inArray(taskSubmissions.status, ['SUBMITTED', 'AI_MARKED', 'AI_FAILED', 'MARKING']),
      opts.groupId ? eq(classGroups.id, opts.groupId) : undefined, opts.pieceId ? eq(taskSubmissions.pieceId, opts.pieceId) : undefined))
    .orderBy(taskSubmissions.submittedAt).limit(500)
  return rows.map(r => ({
    id: r.sub.id, pieceId: r.sub.pieceId, status: r.sub.status, aiPercent: r.sub.aiPercent, late: r.sub.late, submittedAt: r.sub.submittedAt, attemptNumber: r.sub.attemptNumber,
    task: r.task, scale: (r.marking as TaskMarking).scale, passMark: (r.marking as TaskMarking).passMark,
    group: { id: r.groupId, name: r.group }, dueAt: r.dueAt,
    student: { id: r.sub.userId, name: r.student || (r.handle ? `@${r.handle}` : 'Student'), avatarUrl: r.avatarUrl }
  }))
}
