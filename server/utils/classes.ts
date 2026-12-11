import type { H3Event } from 'h3'
import { randomBytes } from 'node:crypto'
import { and, desc, eq, gt, gte, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm'
import { assignmentPieces, assignments, attempts, classGroups, classMembers, courseLessons, courses, dictationAttempts, dictations, exerciseAttempts, grammarGames, grammarPlays, grammarQuestions, grammarTopics, lessonExercises, taskSubmissions, teacherTasks, tests, users, vocabAttempts, vocabCards, vocabDecks } from '../database/schema'
import { deckHomeworkResult, dictationHomeworkResult, grammarHomeworkResult } from '../../shared/utils/authoring'

/**
 * Teachers' classes: a teacher makes a class (/teach, /classes) and shares its join link; students
 * join with it. The teacher sets work (assignments: one or more pieces, each a whole skill of a test
 * or one of its parts, from any tests; done when a member has handed in every piece since it was
 * set), sees each student's results, and marks their Writing and Speaking. Classes
 * are free and have no limit on students. Making a class makes the user a teacher.
 */

type Db = ReturnType<typeof useDb>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const newCode = (length = 8) => Array.from(randomBytes(length), b => CODE_CHARS[b % CODE_CHARS.length]).join('')

/** The roles in order: a role is only ever raised (by making a class), never lowered. */
export const ROLE_RANK: Record<string, number> = { student: 0, teacher: 1, center_owner: 1, admin: 3 }

/** Makes the user a teacher, unless they are one already (or an admin). */
export async function raiseToTeacher(db: Db | Tx, userId: string) {
  const [u] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1)
  if (u && (ROLE_RANK[u.role] ?? 0) < ROLE_RANK.teacher!) await db.update(users).set({ role: 'teacher', updatedAt: new Date() }).where(eq(users.id, userId))
}

/** Whether the user has any class of their own (archived or not). */
export async function hasClasses(userId: string, db: Db | Tx = useDb()) {
  const [row] = await db.select({ one: sql<number>`1` }).from(classGroups).where(eq(classGroups.teacherId, userId)).limit(1)
  return !!row
}

/** A class, for its teacher (admins may look at any). */
export async function requireClassTeacher(event: H3Event, groupId: string) {
  const user = await requireUser(event)
  if (!/^[0-9a-f-]{36}$/i.test(groupId)) throw createError({ statusCode: 404, message: 'Class not found' })
  const [g] = await useDb().select().from(classGroups).where(eq(classGroups.id, groupId)).limit(1)
  if (!g || (g.teacherId !== user.id && user.role !== 'admin')) throw createError({ statusCode: 404, message: 'Class not found' })
  return { user, group: g }
}

/** Whether a viewer teaches a class this user is in: then they may see the user's results and mark their work. */
export async function teachesStudent(viewerId: string, studentId: string) {
  if (viewerId === studentId) return false
  const [row] = await useDb().select({ one: sql<number>`1` }).from(classMembers)
    .innerJoin(classGroups, eq(classGroups.id, classMembers.groupId))
    .where(and(eq(classMembers.userId, studentId), eq(classGroups.teacherId, viewerId))).limit(1)
  return !!row
}

/** The teachers of the classes a student is in (not archived; not the student themselves). */
export async function teachersOf(studentId: string) {
  const rows = await useDb().selectDistinct({ id: classGroups.teacherId }).from(classMembers)
    .innerJoin(classGroups, eq(classGroups.id, classMembers.groupId))
    .where(and(eq(classMembers.userId, studentId), eq(classGroups.archived, false), sql`${classGroups.teacherId} <> ${studentId}`))
  return rows.map(r => r.id)
}

/** Whether the student is in a teacher's class (not archived): that teacher marks their Writing and Speaking. */
export async function inAClass(userId: string) {
  const [row] = await useDb().select({ one: sql<number>`1` }).from(classMembers)
    .innerJoin(classGroups, eq(classGroups.id, classMembers.groupId))
    .where(and(eq(classMembers.userId, userId), eq(classGroups.archived, false), sql`${classGroups.teacherId} <> ${userId}`)).limit(1)
  return !!row
}

/** The classes a student is in, with their teachers' names (for the student's own pages). */
export async function classesOfStudent(userId: string) {
  const rows = await useDb().select({ id: classGroups.id, name: classGroups.name, teacher: users.name, teacherHandle: users.telegramUsername })
    .from(classMembers).innerJoin(classGroups, eq(classGroups.id, classMembers.groupId)).innerJoin(users, eq(users.id, classGroups.teacherId))
    .where(and(eq(classMembers.userId, userId), eq(classGroups.archived, false)))
  return rows.map(r => ({ id: r.id, name: r.name, teacher: r.teacher || (r.teacherHandle ? `@${r.teacherHandle}` : 'Teacher') }))
}

/** A teacher's classes, newest first, with how many students and assignments each has. */
export async function classesOfTeacher(teacherId: string) {
  const rows = await useDb().select({
    g: classGroups,
    students: sql<number>`(select count(*)::int from class_members m where m.group_id = ${classGroups.id})`,
    assignments: sql<number>`(select count(*)::int from assignments a where a.group_id = ${classGroups.id})`
  }).from(classGroups).where(eq(classGroups.teacherId, teacherId)).orderBy(classGroups.archived, desc(classGroups.createdAt))
  return rows.map(r => ({
    id: r.g.id, name: r.g.name, exam: r.g.exam, level: r.g.level, description: r.g.description, joinCode: r.g.joinCode,
    archived: r.g.archived, createdAt: r.g.createdAt, students: r.students, assignments: r.assignments
  }))
}

/** A new class for this user, who becomes a teacher. Walk-in accounts of mock sessions cannot. */
export async function createClass(userId: string, name: string, opts?: { exam?: string | null, level?: string | null, description?: string | null }) {
  const title = name.trim().slice(0, 80)
  if (!title) throw createError({ statusCode: 400, message: 'Give the class a name' })
  const exam = opts?.exam === 'IELTS' ? 'IELTS' : 'MULTILEVEL'
  const level = opts?.level ? String(opts.level).trim().slice(0, 24) || null : null
  const description = opts?.description ? String(opts.description).trim().slice(0, 300) || null : null
  return useDb().transaction(async (tx) => {
    const [u] = await tx.select({ mockOnly: users.mockOnly }).from(users).where(eq(users.id, userId)).limit(1)
    if (!u || u.mockOnly) throw createError({ statusCode: 403, message: 'This account cannot have classes' })
    await raiseToTeacher(tx, userId)
    const [g] = await tx.insert(classGroups).values({ name: title, exam, level, description, teacherId: userId, joinCode: newCode() }).returning()
    return g!
  })
}

/** Joins a class by its code. A teacher cannot join their own class. */
export async function joinClass(userId: string, code: string) {
  const db = useDb()
  const [g] = await db.select().from(classGroups).where(and(eq(classGroups.joinCode, code.trim().toUpperCase()), eq(classGroups.archived, false))).limit(1)
  if (!g) throw createError({ statusCode: 404, message: 'No class has that code. Check it with your teacher.' })
  if (g.teacherId === userId) throw createError({ statusCode: 400, message: 'This is your own class: share its link with your students.' })
  const [u] = await db.select({ mockOnly: users.mockOnly }).from(users).where(eq(users.id, userId)).limit(1)
  if (!u || u.mockOnly) throw createError({ statusCode: 403, message: 'This account cannot join classes' })
  await db.insert(classMembers).values({ groupId: g.id, userId }).onConflictDoNothing()
  return { group: { id: g.id, name: g.name } }
}

/** Takes a student out of a class. */
export async function leaveClass(groupId: string, userId: string) {
  await useDb().delete(classMembers).where(and(eq(classMembers.groupId, groupId), eq(classMembers.userId, userId)))
}

const SKILLS = ['LISTENING', 'READING', 'WRITING', 'SPEAKING']
const nameOf = (u: { name: string | null, telegramUsername: string | null, email: string | null }) => u.name || (u.telegramUsername ? `@${u.telegramUsername}` : u.email) || 'Student'

/** A class's students with where each stands: the average of their last three whole sections per skill. */
export async function groupStudents(groupId: string) {
  const db = useDb()
  const members = await db.select({ id: users.id, name: users.name, telegramUsername: users.telegramUsername, email: users.email, avatarUrl: users.avatarUrl, joinedAt: classMembers.joinedAt })
    .from(classMembers).innerJoin(users, eq(users.id, classMembers.userId)).where(eq(classMembers.groupId, groupId)).orderBy(users.name)
  if (!members.length) return []
  const rows = await db.select({ userId: attempts.userId, skill: attempts.skill, score: attempts.score, band: attempts.band, partNumber: attempts.partNumber, at: attempts.submittedAt })
    .from(attempts).where(inArray(attempts.userId, members.map(m => m.id))).orderBy(desc(attempts.submittedAt)).limit(5000)
  return members.map((m) => {
    const mine = rows.filter(r => r.userId === m.id)
    // In the exam of their latest section: IELTS as a band (to one decimal), Multilevel out of 75.
    const bands: string[] = []
    const level = Object.fromEntries(SKILLS.map((s) => {
      const whole = mine.filter(r => r.skill === s && r.partNumber == null && (r.score != null || r.band != null))
      const inBands = whole[0]?.score == null && whole[0]?.band != null
      if (inBands) bands.push(s)
      const last = whole.map(r => (inBands ? r.band : r.score)).filter((v): v is number => v != null).slice(0, 3)
      if (!last.length) return [s, null]
      const mean = last.reduce((a, v) => a + v, 0) / last.length
      return [s, inBands ? Math.round(mean * 10) / 10 : Math.round(mean)]
    }))
    return { id: m.id, name: nameOf(m), avatarUrl: m.avatarUrl, joinedAt: m.joinedAt, attempts: mine.length, lastActive: mine[0]?.at ?? null, level, bands }
  })
}

type Assignment = { id: string, groupId: string, testId: string | null, skill: string | null, partNumber: number | null, createdAt: Date }
/** A student's hand-in of one piece: the attempt (or hand-in) and its result, and where to see it. */
export interface HandIn { attemptId: string, score: number | null, band: number | null, status: string, at: Date, to?: string | null }
/**
 * One piece of an assignment as lists show it: a test's skill or part, one of the teacher's tasks, or
 * a course quiz; what it is called and where a student does it.
 */
export interface AssignmentPiece {
  id: string
  kind: 'TEST' | 'TASK' | 'EXERCISE' | 'DECK' | 'GRAMMAR' | 'DICTATION'
  testId: string | null
  skill: string | null
  partNumber: number | null
  taskId: string | null
  exerciseId: string | null
  deckId: string | null
  grammarTopicId: string | null
  dictationId: string | null
  test: { slug: string, title: string, module: string } | null
  /** TASK / EXERCISE / DECK / GRAMMAR / DICTATION: its title (and the course for a quiz). */
  title: string | null
  course: string | null
  to: string | null
}

const pieceTo = (slug: string, skill: string, partNumber: number | null) => `/tests/${slug}/${skill.toLowerCase()}${partNumber ? `?part=${partNumber}` : ''}`

/** The pieces of some assignments, in order, with their tests, tasks or quizzes (one with none is its own first piece). */
export async function piecesOf(list: Assignment[]): Promise<Map<string, AssignmentPiece[]>> {
  const out = new Map<string, AssignmentPiece[]>()
  if (!list.length) return out
  const db = useDb()
  const rows = await db.select({ p: assignmentPieces, slug: tests.slug, title: tests.title, module: tests.module, taskTitle: teacherTasks.title, exTitle: lessonExercises.title, courseTitle: courses.title, deckTitle: vocabDecks.title, topicTitle: grammarTopics.title, topicSlug: grammarTopics.slug, dictationTitle: dictations.title })
    .from(assignmentPieces)
    .leftJoin(tests, eq(tests.id, assignmentPieces.testId))
    .leftJoin(vocabDecks, eq(vocabDecks.id, assignmentPieces.deckId))
    .leftJoin(grammarTopics, eq(grammarTopics.id, assignmentPieces.grammarTopicId))
    .leftJoin(dictations, eq(dictations.id, assignmentPieces.dictationId))
    .leftJoin(teacherTasks, eq(teacherTasks.id, assignmentPieces.taskId))
    .leftJoin(lessonExercises, eq(lessonExercises.id, assignmentPieces.exerciseId))
    .leftJoin(courseLessons, eq(courseLessons.id, lessonExercises.lessonId))
    .leftJoin(courses, eq(courses.id, courseLessons.courseId))
    .where(inArray(assignmentPieces.assignmentId, list.map(a => a.id))).orderBy(assignmentPieces.position)
  for (const r of rows) {
    const kind = (['TASK', 'EXERCISE', 'DECK', 'GRAMMAR', 'DICTATION'].includes(r.p.kind) ? r.p.kind : 'TEST') as AssignmentPiece['kind']
    const piece: AssignmentPiece = {
      id: r.p.id, kind, testId: r.p.testId, skill: r.p.skill, partNumber: r.p.partNumber, taskId: r.p.taskId, exerciseId: r.p.exerciseId,
      deckId: r.p.deckId, grammarTopicId: r.p.grammarTopicId, dictationId: r.p.dictationId,
      test: r.slug ? { slug: r.slug, title: r.title!, module: r.module! } : null,
      title: kind === 'TASK' ? r.taskTitle : kind === 'EXERCISE' ? r.exTitle : kind === 'DECK' ? r.deckTitle : kind === 'GRAMMAR' ? r.topicTitle : kind === 'DICTATION' ? r.dictationTitle : null,
      course: kind === 'EXERCISE' ? r.courseTitle : null,
      // Tasks and quizzes are done on the work page; a test piece in the test; a deck or topic where it is played.
      to: kind === 'TEST'
        ? (r.slug && r.p.skill ? pieceTo(r.slug, r.p.skill, r.p.partNumber) : null)
        : kind === 'DECK'
          ? (r.p.deckId ? `/words/decks/${r.p.deckId}` : null)
          : kind === 'GRAMMAR'
            ? (r.topicSlug ? `/grammar/${r.topicSlug}` : null)
            : kind === 'DICTATION'
              ? (r.p.dictationId ? `/discover/dictation/${r.p.dictationId}` : null)
              : `/work/${r.p.id}`
    }
    out.set(r.p.assignmentId, [...(out.get(r.p.assignmentId) ?? []), piece])
  }
  // Set before pieces existed and not backfilled: the assignment itself.
  const missing = list.filter(a => !out.has(a.id) && a.testId && a.skill)
  if (missing.length) {
    const ts = await db.select({ id: tests.id, slug: tests.slug, title: tests.title, module: tests.module }).from(tests).where(inArray(tests.id, missing.map(a => a.testId!)))
    for (const a of missing) {
      const t = ts.find(x => x.id === a.testId)
      out.set(a.id, [{ id: a.id, kind: 'TEST', testId: a.testId, skill: a.skill, partNumber: a.partNumber, taskId: null, exerciseId: null, deckId: null, grammarTopicId: null, dictationId: null, title: null, course: null,
        test: t ? { slug: t.slug, title: t.title, module: t.module } : null, to: t ? pieceTo(t.slug, a.skill!, a.partNumber) : null }])
    }
  }
  return out
}

/** A percentage as a hand-in's score: an IELTS band and a score of 75, so pieces of any kind average together. */
const fromPercent = (p: number | null) => (p == null ? { score: null, band: null } : { score: percentTo75(p), band: percentToBand(p) })

/**
 * Each member's first hand-in of each piece since the assignment was set: { userId: { pieceId: hand-in } }.
 * A test piece is its attempt; a task its latest hand-in that was not returned (marked once the teacher,
 * or the AI alone, has marked it); a quiz its best attempt.
 */
export async function assignmentProgress(a: Assignment, pieces: AssignmentPiece[], memberIds: string[]) {
  const progress = new Map<string, Record<string, HandIn>>()
  if (!memberIds.length || !pieces.length) return progress
  const db = useDb()
  const set = (userId: string, pieceId: string, h: HandIn, replace = false) => {
    const mine = progress.get(userId) ?? {}
    if (replace || !mine[pieceId]) mine[pieceId] = h
    progress.set(userId, mine)
  }
  const testPieces = pieces.filter(p => p.kind === 'TEST' && p.testId)
  const taskPieces = pieces.filter(p => p.kind === 'TASK')
  const exPieces = pieces.filter(p => p.kind === 'EXERCISE' && p.exerciseId)
  const deckPieces = pieces.filter(p => p.kind === 'DECK' && p.deckId)
  const topicPieces = pieces.filter(p => p.kind === 'GRAMMAR' && p.grammarTopicId)
  const dictationPieces = pieces.filter(p => p.kind === 'DICTATION' && p.dictationId)
  await Promise.all([deckProgress(a, deckPieces, memberIds, set), grammarProgressOf(a, topicPieces, memberIds, set), dictationProgressOf(a, dictationPieces, memberIds, set)])
  const [attemptRows, subRows, exRows] = await Promise.all([
    testPieces.length
      ? db.select({ id: attempts.id, userId: attempts.userId, testId: attempts.testId, skill: attempts.skill, partNumber: attempts.partNumber, score: attempts.score, band: attempts.band, status: attempts.status, at: attempts.submittedAt })
          .from(attempts).where(and(inArray(attempts.userId, memberIds), inArray(attempts.testId, [...new Set(testPieces.map(p => p.testId!))]), gte(attempts.submittedAt, a.createdAt))).orderBy(attempts.submittedAt)
      : [],
    taskPieces.length
      ? db.select({ id: taskSubmissions.id, pieceId: taskSubmissions.pieceId, userId: taskSubmissions.userId, status: taskSubmissions.status, finalPercent: taskSubmissions.finalPercent, at: taskSubmissions.submittedAt })
          .from(taskSubmissions).where(and(inArray(taskSubmissions.userId, memberIds), inArray(taskSubmissions.pieceId, taskPieces.map(p => p.id)))).orderBy(taskSubmissions.submittedAt)
      : [],
    exPieces.length
      ? db.select({ id: exerciseAttempts.id, userId: exerciseAttempts.userId, exerciseId: exerciseAttempts.exerciseId, score: exerciseAttempts.score, at: exerciseAttempts.submittedAt, review: exerciseAttempts.reviewStatus })
          .from(exerciseAttempts).where(and(inArray(exerciseAttempts.userId, memberIds), inArray(exerciseAttempts.exerciseId, exPieces.map(p => p.exerciseId!)), gte(exerciseAttempts.submittedAt, a.createdAt))).orderBy(exerciseAttempts.submittedAt)
      : []
  ])
  for (const r of attemptRows) {
    const piece = testPieces.find(p => p.testId === r.testId && p.skill === r.skill && (p.partNumber ?? null) === (r.partNumber ?? null))
    if (piece) set(r.userId, piece.id, { attemptId: r.id, score: r.score, band: r.band, status: r.status, at: r.at })
  }
  // The latest hand-in counts; one returned for a redo is not handed in.
  for (const r of subRows) {
    const piece = taskPieces.find(p => p.id === r.pieceId)!
    if (r.status === 'RETURNED') {
      progress.set(r.userId, Object.fromEntries(Object.entries(progress.get(r.userId) ?? {}).filter(([k]) => k !== piece.id)))
      continue
    }
    const marked = r.status === 'MARKED'
    set(r.userId, piece.id, { attemptId: r.id, ...fromPercent(marked ? r.finalPercent : null), status: marked ? 'GRADED' : 'SUBMITTED', at: r.at, to: piece.to }, true)
  }
  // A quiz: its best attempt (written answers waiting for the teacher keep it waiting).
  for (const r of exRows) {
    const piece = exPieces.find(p => p.exerciseId === r.exerciseId)!
    const prev = progress.get(r.userId)?.[piece.id]
    const h: HandIn = { attemptId: r.id, ...fromPercent(r.review === 'PENDING' ? null : r.score), status: r.review === 'PENDING' ? 'SUBMITTED' : 'GRADED', at: r.at, to: piece.to }
    if (!prev || (h.score ?? -1) > (prev.score ?? -1)) set(r.userId, piece.id, h, true)
  }
  return progress
}

type SetHandIn = (userId: string, pieceId: string, h: HandIn, replace?: boolean) => void

/**
 * Decks set as homework: done once every card of the deck has been answered in rounds played since it
 * was set; its mark is the share of cards whose latest answer was right.
 */
async function deckProgress(a: Assignment, pieces: AssignmentPiece[], memberIds: string[], set: SetHandIn) {
  if (!pieces.length || !memberIds.length) return
  const db = useDb()
  const deckIds = [...new Set(pieces.map(p => p.deckId!))]
  const [cards, rounds] = await Promise.all([
    db.select({ id: vocabCards.id, deckId: vocabCards.deckId }).from(vocabCards).where(inArray(vocabCards.deckId, deckIds)),
    db.select({ id: vocabAttempts.id, userId: vocabAttempts.userId, deckId: vocabAttempts.deckId, items: vocabAttempts.items, at: vocabAttempts.createdAt })
      .from(vocabAttempts)
      .where(and(inArray(vocabAttempts.userId, memberIds), inArray(vocabAttempts.deckId, deckIds), gte(vocabAttempts.createdAt, a.createdAt)))
      .orderBy(vocabAttempts.createdAt)
  ])
  for (const piece of pieces) {
    const cardIds = cards.filter(c => c.deckId === piece.deckId).map(c => c.id)
    for (const userId of memberIds) {
      const mine = rounds.filter(r => r.userId === userId && r.deckId === piece.deckId)
      if (!mine.length) continue
      const r = deckHomeworkResult(cardIds, mine.flatMap(x => x.items ?? []))
      if (!r?.done) continue
      const last = mine[mine.length - 1]!
      set(userId, piece.id, { attemptId: last.id, ...fromPercent(r.percent), status: 'GRADED', at: last.at, to: piece.to }, true)
    }
  }
}

/**
 * Grammar topics set as homework: done once every game of the topic has been played since it was set;
 * its mark is the mean of the best score in each game.
 */
async function grammarProgressOf(a: Assignment, pieces: AssignmentPiece[], memberIds: string[], set: SetHandIn) {
  if (!pieces.length || !memberIds.length) return
  const db = useDb()
  const topicIds = [...new Set(pieces.map(p => p.grammarTopicId!))]
  const [games, plays] = await Promise.all([
    db.selectDistinct({ id: grammarGames.id, topicId: grammarGames.topicId }).from(grammarGames)
      .innerJoin(grammarQuestions, eq(grammarQuestions.gameId, grammarGames.id))
      .where(inArray(grammarGames.topicId, topicIds)),
    db.select({ id: grammarPlays.id, userId: grammarPlays.userId, topicId: grammarPlays.topicId, gameId: grammarPlays.gameId, percent: grammarPlays.percent, at: grammarPlays.createdAt })
      .from(grammarPlays)
      .where(and(inArray(grammarPlays.userId, memberIds), inArray(grammarPlays.topicId, topicIds), gte(grammarPlays.createdAt, a.createdAt)))
      .orderBy(grammarPlays.createdAt)
  ])
  for (const piece of pieces) {
    const gameIds = games.filter(g => g.topicId === piece.grammarTopicId).map(g => g.id)
    for (const userId of memberIds) {
      const mine = plays.filter(p => p.userId === userId && p.topicId === piece.grammarTopicId && p.gameId)
      if (!mine.length) continue
      const best: Record<string, number> = {}
      for (const p of mine) best[p.gameId!] = Math.max(best[p.gameId!] ?? 0, p.percent)
      const r = grammarHomeworkResult(gameIds, best)
      if (!r?.done) continue
      const last = mine[mine.length - 1]!
      set(userId, piece.id, { attemptId: last.id, ...fromPercent(r.percent), status: 'GRADED', at: last.at, to: piece.to }, true)
    }
  }
}

/** Dictations set as homework: done with the first go since it was set; the best go is its mark. */
async function dictationProgressOf(a: Assignment, pieces: AssignmentPiece[], memberIds: string[], set: SetHandIn) {
  if (!pieces.length || !memberIds.length) return
  const ids = [...new Set(pieces.map(p => p.dictationId!))]
  const goes = await useDb().select({ id: dictationAttempts.id, userId: dictationAttempts.userId, dictationId: dictationAttempts.dictationId, percent: dictationAttempts.percent, at: dictationAttempts.createdAt })
    .from(dictationAttempts)
    .where(and(inArray(dictationAttempts.userId, memberIds), inArray(dictationAttempts.dictationId, ids), gte(dictationAttempts.createdAt, a.createdAt)))
    .orderBy(dictationAttempts.createdAt)
  for (const piece of pieces) {
    for (const userId of memberIds) {
      const mine = goes.filter(g => g.userId === userId && g.dictationId === piece.dictationId)
      const r = dictationHomeworkResult(mine.map(g => g.percent))
      if (!r.done) continue
      const last = mine[mine.length - 1]!
      set(userId, piece.id, { attemptId: last.id, ...fromPercent(r.percent), status: 'GRADED', at: last.at, to: piece.to }, true)
    }
  }
}

/**
 * A member's hand-in of the whole assignment, once every piece is done: its result is the mean of the
 * pieces' (bands to the nearest half, scores to a whole number) once all are marked; otherwise it waits.
 */
export function wholeHandIn(pieces: AssignmentPiece[], done: Record<string, HandIn> | undefined): (HandIn & { pieces: Record<string, HandIn> }) | null {
  if (!done || !pieces.length || pieces.some(p => !done[p.id])) return null
  const list = pieces.map(p => done[p.id]!)
  if (list.length === 1) return { ...list[0]!, pieces: done }
  const mean = (xs: (number | null)[]) => (xs.every(x => x != null) ? (xs as number[]).reduce((x, y) => x + y, 0) / xs.length : null)
  const band = mean(list.map(h => h.band))
  const score = mean(list.map(h => h.score))
  const waiting = list.find(h => h.score == null && h.band == null)
  return {
    attemptId: list[0]!.attemptId,
    score: score == null ? null : Math.round(score),
    band: band == null ? null : roundToHalfBand(band),
    status: waiting?.status ?? list[0]!.status,
    at: list.reduce((m, h) => (h.at > m ? h.at : m), list[0]!.at),
    to: list[0]!.to ?? null,
    pieces: done
  }
}

/** Each member's hand-in of an assignment, for those who have done every piece. */
export async function assignmentHandIns(a: Assignment, memberIds: string[], pieces?: AssignmentPiece[]) {
  const list = pieces ?? (await piecesOf([a])).get(a.id) ?? []
  const progress = await assignmentProgress(a, list, memberIds)
  const out = new Map<string, HandIn & { pieces: Record<string, HandIn> }>()
  for (const [userId, done] of progress) {
    const whole = wholeHandIn(list, done)
    if (whole) out.set(userId, whole)
  }
  return out
}

/**
 * An assignment as lists show it: its pieces (each with how many have done it, and for one student
 * their hand-in), how many have done all of it and their average. Its skill, part, test and link are
 * its first piece's, as before.
 */
export async function assignmentView(a: Assignment & { note: string | null, dueAt: Date | null }, memberIds: string[], pieceMap?: Map<string, AssignmentPiece[]>) {
  const pieces = (pieceMap ?? await piecesOf([a])).get(a.id) ?? []
  const progress = await assignmentProgress(a, pieces, memberIds)
  const whole = new Map<string, NonNullable<ReturnType<typeof wholeHandIn>>>()
  for (const [userId, done] of progress) {
    const w = wholeHandIn(pieces, done)
    if (w) whole.set(userId, w)
  }
  // An IELTS group's work is marked in bands (its average to one decimal), a Multilevel one out of 75:
  // the exam of its first test, else the group's.
  const first = pieces[0] ?? null
  const testPiece = pieces.find(p => p.test)
  const exam = testPiece
    ? examOfTest(testPiece.test)
    : ((await useDb().select({ exam: classGroups.exam }).from(classGroups).where(eq(classGroups.id, a.groupId)).limit(1))[0]?.exam === 'IELTS' ? 'IELTS' : 'MULTILEVEL')
  const ielts = exam === 'IELTS'
  const scores = [...whole.values()].map(d => (ielts ? d.band : d.score)).filter((s): s is number => s != null)
  const mean = scores.length ? scores.reduce((x, y) => x + y, 0) / scores.length : null
  const one = memberIds.length === 1 ? memberIds[0]! : null
  return {
    id: a.id, skill: first?.skill ?? a.skill, partNumber: first?.partNumber ?? a.partNumber, note: a.note, dueAt: a.dueAt, createdAt: a.createdAt,
    test: first?.test ? { slug: first.test.slug, title: first.test.title } : null,
    to: first?.to ?? null,
    pieces: pieces.map(p => ({
      ...p,
      test: p.test ? { slug: p.test.slug, title: p.test.title } : null,
      done: [...progress.values()].filter(d => d[p.id]).length,
      ...(one ? { mine: progress.get(one)?.[p.id] ?? null } : {})
    })),
    exam, done: whole.size, of: memberIds.length,
    average: mean == null ? null : ielts ? Math.round(mean * 10) / 10 : Math.round(mean),
    ...(one ? { mine: whole.get(one) ?? null } : {})
  }
}

/**
 * Every hour: class work due within the next day (and more than an hour away) gets one Telegram
 * reminder to each student of the class who has not handed it in. Work set less than six hours ago
 * is left alone (its "new work" message is still fresh).
 */
export async function sendWorkDueReminders(now = new Date()) {
  const db = useDb()
  const due = await db.select({ a: assignments, group: classGroups.name }).from(assignments)
    .innerJoin(classGroups, eq(classGroups.id, assignments.groupId))
    .where(and(isNull(assignments.dueRemindedAt), eq(classGroups.archived, false),
      gt(assignments.dueAt, new Date(now.getTime() + 3_600_000)), lt(assignments.dueAt, new Date(now.getTime() + 86_400_000)),
      lt(assignments.createdAt, new Date(now.getTime() - 6 * 3_600_000))))
    .limit(200)
  let sent = 0
  for (const { a, group } of due) {
    await db.update(assignments).set({ dueRemindedAt: now }).where(eq(assignments.id, a.id))
    const members = (await db.select({ id: classMembers.userId }).from(classMembers).where(eq(classMembers.groupId, a.groupId))).map(m => m.id)
    if (!members.length) continue
    const pieces = (await piecesOf([a])).get(a.id) ?? []
    const done = await assignmentHandIns(a, members, pieces)
    const first = pieces[0]
    if (!first?.to) continue
    // One test piece opens in its test; anything else in the group, where each piece has its own start.
    const path = pieces.length === 1 && first.kind === 'TEST' ? first.to : `/groups/${a.groupId}`
    for (const id of members.filter(m => !done.has(m))) {
      if (await notifyUser(id, l => ({ text: MSG.workDue(l, group, MSG.workList(l, pieces), a.dueAt!), path, button: MSG.start[l] })).catch(() => false)) sent++
    }
  }
  return { assignments: due.length, sent }
}

/** A week after work with no due date was set, its teacher hears who has not done it. */
export const UNDATED_WORK_REPORT_DAYS = 7

/**
 * Once homework is due (or, with no due date, a week after it was set), the class's teacher gets one
 * message: who has not handed it all in, and how much of it each did. Work due more than two days
 * ago, or in an archived class, is not reported; nor work everyone did. Students who joined after it
 * was due are not counted.
 */
export async function sendMissedWorkReports(now = new Date()) {
  const db = useDb()
  const DAY = 86_400_000
  const undated = UNDATED_WORK_REPORT_DAYS * DAY
  const rows = await db.select({ a: assignments, group: classGroups.name, teacherId: classGroups.teacherId }).from(assignments)
    .innerJoin(classGroups, eq(classGroups.id, assignments.groupId))
    .where(and(isNull(assignments.missedReportedAt), eq(classGroups.archived, false), or(
      and(lte(assignments.dueAt, now), gt(assignments.dueAt, new Date(now.getTime() - 2 * DAY))),
      and(isNull(assignments.dueAt), lte(assignments.createdAt, new Date(now.getTime() - undated)), gt(assignments.createdAt, new Date(now.getTime() - undated - 2 * DAY)))
    )))
    .limit(200)
  let sent = 0
  for (const { a, group, teacherId } of rows) {
    await db.update(assignments).set({ missedReportedAt: now }).where(eq(assignments.id, a.id))
    const due = a.dueAt ?? new Date(a.createdAt.getTime() + undated)
    const members = await db.select({ id: users.id, name: users.name, email: users.email }).from(classMembers)
      .innerJoin(users, eq(users.id, classMembers.userId))
      .where(and(eq(classMembers.groupId, a.groupId), lte(classMembers.joinedAt, due)))
    const students = members.filter(m => m.id !== teacherId)
    if (!students.length) continue
    const pieces = (await piecesOf([a])).get(a.id) ?? []
    if (!pieces.length) continue
    const progress = await assignmentProgress(a, pieces, students.map(m => m.id))
    const missing = students
      .map(m => ({ name: m.name?.trim() || m.email || 'Student', done: Object.keys(progress.get(m.id) ?? {}).filter(k => pieces.some(p => p.id === k)).length, of: pieces.length }))
      .filter(m => m.done < m.of)
      .sort((x, y) => y.done - x.done || x.name.localeCompare(y.name))
    if (!missing.length) continue
    const ok = await notifyUser(teacherId, l => ({
      text: MSG.missedWork(l, group, MSG.workList(l, pieces), due, students.length, missing),
      path: `/classes/${a.groupId}?tab=assignments`,
      button: MSG.openClass[l]
    })).catch(() => false)
    if (ok) sent++
  }
  return { assignments: rows.length, sent }
}
