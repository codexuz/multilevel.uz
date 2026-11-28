import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import type {
  courseLessons } from '../database/schema'
import {
  courseAssignmentSubmissions,
  lessonProgress,
  users
} from '../database/schema'
import type { AssignmentAttachment, AssignmentConfig } from '../../shared/utils/lms'
import { DEFAULT_ASSIGNMENT_CONFIG } from '../../shared/utils/lms'

type Lesson = typeof courseLessons.$inferSelect
type Viewer = { id: string, role: string }

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)
const nameOf = (u: { name: string | null, telegramUsername: string | null, email: string | null }) =>
  u.name || (u.telegramUsername ? `@${u.telegramUsername}` : u.email) || 'Student'

/** Validates and normalizes an assignment's configuration object. */
export function normalizeAssignmentConfig(raw: unknown, base?: Partial<AssignmentConfig> | null): AssignmentConfig {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const prev = { ...DEFAULT_ASSIGNMENT_CONFIG, ...(base ?? {}) }

  let deadline: string | null = prev.deadline
  if (src.deadline !== undefined) {
    if (src.deadline === null || src.deadline === '') {
      deadline = null
    } else {
      const d = new Date(String(src.deadline))
      if (Number.isNaN(d.getTime())) throw createError({ statusCode: 400, message: 'Invalid assignment deadline' })
      deadline = d.toISOString()
    }
  }

  let totalPoints = prev.totalPoints
  if (src.totalPoints !== undefined) {
    const n = Math.round(Number(src.totalPoints))
    if (!Number.isFinite(n) || n < 1 || n > 1000) throw createError({ statusCode: 400, message: 'Total points must be 1–1000' })
    totalPoints = n
  }

  let passPoints = prev.passPoints
  if (src.passPoints !== undefined) {
    const n = Math.round(Number(src.passPoints))
    if (!Number.isFinite(n) || n < 0 || n > totalPoints) throw createError({ statusCode: 400, message: `Pass points must be 0–${totalPoints}` })
    passPoints = n
  }
  if (passPoints > totalPoints) passPoints = totalPoints

  let maxFileSizeMb = prev.maxFileSizeMb
  if (src.maxFileSizeMb !== undefined) {
    const n = Math.round(Number(src.maxFileSizeMb))
    if (!Number.isFinite(n) || n < 1 || n > 100) throw createError({ statusCode: 400, message: 'Max file size must be 1–100 MB' })
    maxFileSizeMb = n
  }

  let maxFiles = prev.maxFiles
  if (src.maxFiles !== undefined) {
    const n = Math.round(Number(src.maxFiles))
    if (!Number.isFinite(n) || n < 0 || n > 20) throw createError({ statusCode: 400, message: 'Upload limit must be 0–20 files' })
    maxFiles = n
  }

  let maxResubmissions: number | null = prev.maxResubmissions
  if (src.maxResubmissions !== undefined) {
    if (src.maxResubmissions === null || src.maxResubmissions === '') {
      maxResubmissions = null
    } else {
      const n = Math.round(Number(src.maxResubmissions))
      if (!Number.isFinite(n) || n < 0 || n > 50) throw createError({ statusCode: 400, message: 'Resubmission attempts must be 0–50 (or blank for unlimited)' })
      maxResubmissions = n
    }
  }

  const allowLate = src.allowLate !== undefined ? !!src.allowLate : prev.allowLate
  const requiredForCompletion = src.requiredForCompletion !== undefined ? !!src.requiredForCompletion : prev.requiredForCompletion

  return {
    deadline,
    totalPoints,
    passPoints,
    maxFileSizeMb,
    maxFiles,
    maxResubmissions,
    allowLate,
    requiredForCompletion
  }
}

export function configOfAssignment(lesson: Pick<Lesson, 'assignmentConfig'>): AssignmentConfig {
  return { ...DEFAULT_ASSIGNMENT_CONFIG, ...(lesson.assignmentConfig ?? {}) }
}

/** Student submits (or resubmits) a course assignment. */
export async function submitCourseAssignment(viewer: Viewer, lesson: Lesson, body: Record<string, unknown>) {
  if (lesson.itemType !== 'ASSIGNMENT') throw createError({ statusCode: 400, message: 'This item is not an assignment' })
  const course = await findCourse(lesson.courseId)
  const access = await accessTo(viewer, course)
  if (!access.see || !access.learn) throw createError({ statusCode: 403, message: 'Enroll in the course to submit this assignment' })

  const db = useDb()
  const { modules, lessons } = await loadOrderedCurriculum(course.id)
  const doneRows = lessons.length
    ? await db.select({ id: lessonProgress.lessonId }).from(lessonProgress)
        .where(and(eq(lessonProgress.userId, viewer.id), inArray(lessonProgress.lessonId, lessons.map(l => l.id))))
    : []
  const drip = evaluateCourseDrip(course, modules, lessons, new Set(doneRows.map(r => r.id)), access.teaches).get(lesson.id)
  if (!access.teaches && drip?.locked) {
    throw createError({ statusCode: 403, message: 'This assignment is locked by content drip', data: { code: 'DRIP_LOCKED', drip } })
  }

  const cfg = configOfAssignment(lesson)
  const now = new Date()
  const isLate = !!cfg.deadline && now.getTime() > new Date(cfg.deadline).getTime()
  if (isLate && !cfg.allowLate && !access.teaches) {
    throw createError({ statusCode: 400, message: 'The submission deadline has passed' })
  }

  const existing = await db.select({ id: courseAssignmentSubmissions.id })
    .from(courseAssignmentSubmissions)
    .where(and(eq(courseAssignmentSubmissions.lessonId, lesson.id), eq(courseAssignmentSubmissions.userId, viewer.id)))

  const maxTotalSubmissions = cfg.maxResubmissions === null ? null : cfg.maxResubmissions + 1
  if (!access.teaches && maxTotalSubmissions !== null && existing.length >= maxTotalSubmissions) {
    throw createError({
      statusCode: 400,
      message: cfg.maxResubmissions === 0
        ? 'Resubmissions are not allowed for this assignment'
        : `Maximum resubmission limit (${cfg.maxResubmissions}) reached`
    })
  }

  const content = sanitizeRichText(String(body.content ?? '')).slice(0, 50_000) || null
  const rawFiles = Array.isArray(body.attachments) ? body.attachments : []
  if (rawFiles.length > cfg.maxFiles) {
    throw createError({ statusCode: 400, message: `You can upload at most ${cfg.maxFiles} file${cfg.maxFiles === 1 ? '' : 's'}` })
  }

  const maxBytes = cfg.maxFileSizeMb * 1024 * 1024
  const attachments: AssignmentAttachment[] = rawFiles.map((f: any) => {
    const url = String(f?.url ?? '')
    const key = s3KeyFromUrl(url)
    if (!key?.startsWith('courses/')) throw createError({ statusCode: 400, message: 'Upload assignment files here' })
    const size = Number.isFinite(Number(f?.size)) ? Math.round(Number(f.size)) : null
    if (size !== null && size > maxBytes) {
      throw createError({ statusCode: 400, message: `Each file must be at most ${cfg.maxFileSizeMb} MB` })
    }
    return {
      name: text(f?.name, 160) || 'Attachment',
      url,
      size
    }
  })

  if (!content && !attachments.length) {
    throw createError({ statusCode: 400, message: 'Write your answer or attach at least one file' })
  }

  const [submission] = await db.insert(courseAssignmentSubmissions).values({
    lessonId: lesson.id,
    userId: viewer.id,
    attemptNumber: existing.length + 1,
    content,
    attachments,
    status: 'SUBMITTED',
    isLate,
    passed: cfg.passPoints === 0
  }).returning()

  let autoCompleted = false
  if (cfg.passPoints === 0 && !access.teaches) {
    await db.insert(lessonProgress).values({ lessonId: lesson.id, userId: viewer.id }).onConflictDoNothing()
    await awardXpQuietly(viewer.id, 'lesson', XP.lesson, `lesson:${lesson.id}`)
    autoCompleted = true
  }

  return { submission: submission!, autoCompleted }
}

/** Lists all student submissions for an assignment (for the course's teacher or admin). */
export async function listCourseAssignmentSubmissions(lesson: Lesson) {
  const db = useDb()
  const rows = await db.select({
    sub: courseAssignmentSubmissions,
    studentName: users.name,
    studentEmail: users.email,
    studentTg: users.telegramUsername,
    studentAvatarUrl: users.avatarUrl
  }).from(courseAssignmentSubmissions)
    .innerJoin(users, eq(users.id, courseAssignmentSubmissions.userId))
    .where(eq(courseAssignmentSubmissions.lessonId, lesson.id))
    .orderBy(desc(courseAssignmentSubmissions.submittedAt))

  return rows.map(r => ({
    ...r.sub,
    studentName: nameOf({ name: r.studentName, email: r.studentEmail, telegramUsername: r.studentTg }),
    studentAvatarUrl: r.studentAvatarUrl
  }))
}

/** Teacher/admin grades a student's assignment submission or requests revision. */
export async function gradeCourseAssignmentSubmission(teacher: Viewer, submissionId: string, body: Record<string, unknown>) {
  if (!/^[0-9a-f-]{36}$/i.test(submissionId)) throw createError({ statusCode: 404, message: 'Submission not found' })
  const db = useDb()
  const [sub] = await db.select().from(courseAssignmentSubmissions).where(eq(courseAssignmentSubmissions.id, submissionId)).limit(1)
  if (!sub) throw createError({ statusCode: 404, message: 'Submission not found' })

  const lesson = await findLesson(sub.lessonId)
  const course = await findCourse(lesson.courseId)
  if (course.teacherId !== teacher.id && teacher.role !== 'admin') {
    throw createError({ statusCode: 403, message: 'Only the course teacher can grade this assignment' })
  }

  const cfg = configOfAssignment(lesson)
  const status = String(body.status ?? 'GRADED').toUpperCase()
  if (!['GRADED', 'REVISION_REQUESTED'].includes(status)) {
    throw createError({ statusCode: 400, message: 'Invalid status' })
  }

  let score: number | null = sub.score
  if (body.score !== undefined && body.score !== null && body.score !== '') {
    const n = Math.round(Number(body.score))
    if (!Number.isFinite(n) || n < 0 || n > cfg.totalPoints) {
      throw createError({ statusCode: 400, message: `Points must be 0–${cfg.totalPoints}` })
    }
    score = n
  } else if (status === 'GRADED' && score === null) {
    throw createError({ statusCode: 400, message: 'Enter points to grade this submission' })
  }

  const feedback = body.feedback !== undefined ? (text(body.feedback, 4000) || null) : sub.feedback
  const passed = status === 'GRADED' && score !== null && score >= cfg.passPoints

  const [updated] = await db.update(courseAssignmentSubmissions).set({
    status,
    score,
    passed,
    feedback,
    gradedById: teacher.id,
    gradedAt: new Date(),
    updatedAt: new Date()
  }).where(eq(courseAssignmentSubmissions.id, sub.id)).returning()

  if (passed) {
    await db.insert(lessonProgress).values({ lessonId: lesson.id, userId: sub.userId }).onConflictDoNothing()
    await awardXpQuietly(sub.userId, 'lesson', XP.lesson, `lesson:${lesson.id}`)
  }

  return updated!
}

/** Count submissions & pending-review submissions per assignment lesson ID. */
export async function assignmentSubmissionCounts(lessonIds: string[]) {
  if (!lessonIds.length) return new Map<string, { total: number, pending: number }>()
  const rows = await useDb().select({
    lessonId: courseAssignmentSubmissions.lessonId,
    total: sql<number>`count(*)::int`,
    pending: sql<number>`count(*) filter (where ${courseAssignmentSubmissions.status} = 'SUBMITTED')::int`
  }).from(courseAssignmentSubmissions)
    .where(inArray(courseAssignmentSubmissions.lessonId, lessonIds))
    .groupBy(courseAssignmentSubmissions.lessonId)
  return new Map(rows.map(r => [r.lessonId, { total: r.total, pending: r.pending }]))
}
