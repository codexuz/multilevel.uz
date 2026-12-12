import type { SQLWrapper } from 'drizzle-orm'
import { and, count, desc, eq, ilike, inArray, isNotNull, isNull, max, ne, or, sql } from 'drizzle-orm'
import {
  answers, attempts, essays, parts, questionGroups, questionItems, sectionItems, sections,
  speakingParts, speakingQuestions, speakingResponses, tests, users, writingTasks
} from '../database/schema'

/**
 * The test library and the tests built from it, as in the erp-lms IELTS addon
 * (ielts-content.service.ts). Parts, writing tasks and speaking parts are written once and placed
 * into any number of tests. Changing one that candidates already answered is refused where it
 * would lose their answers, and allowed where it would not.
 */

type Body = Record<string, any>

const paging = (query: Body, maxLimit = 100) => {
  const page = Math.max(1, Math.floor(Number(query.page) || 1))
  const limit = Math.min(maxLimit, Math.max(1, Math.floor(Number(query.limit) || 20)))
  return { page, limit, offset: (page - 1) * limit }
}
export const paged = <T>(items: T[], total: number, page: number, limit: number) =>
  ({ items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) })
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null)
const optional = <T>(value: T | undefined, fallback: T) => (value === undefined ? fallback : value)
const bad = (message: string) => createError({ statusCode: 400, message })
const conflict = (message: string) => createError({ statusCode: 409, message })
const notFound = (message: string) => createError({ statusCode: 404, message })
/** The exam a library item or a filter is for: IELTS, or Multilevel when not said. */
const examFrom = (value: unknown): Exam => (isExam(value) ? value : 'MULTILEVEL')
/** A filter on an item's exam, when one is asked for. */
const examFilter = (column: any, value: unknown) => (isExam(value) ? eq(column, value) : undefined)
/**
 * Ownership scope: teachers strictly see only their own rows; admins can filter platform vs teachers,
 * or one teacher's (?teacher=<id>).
 */
const ownerFilter = (column: any, teacherId?: string | null, ownerMode?: unknown, oneTeacher?: unknown) => {
  if (teacherId) return eq(column, teacherId)
  if (typeof oneTeacher === 'string' && /^[0-9a-f-]{36}$/i.test(oneTeacher)) return eq(column, oneTeacher)
  if (ownerMode === 'platform') return isNull(column)
  if (ownerMode === 'teachers') return isNotNull(column)
  return undefined
}
/** ?used=IN_TEST: placed in at least one test; ?used=UNUSED: in none yet (the library's spare items). */
const usedFilter = (link: 'part_id' | 'writing_task_id' | 'speaking_part_id', id: any, value: unknown) => {
  const placed = sql`exists (select 1 from ${sectionItems} si where si.${sql.raw(link)} = ${id})`
  return value === 'IN_TEST' ? placed : value === 'UNUSED' ? sql`not ${placed}` : undefined
}
/** The tests each item is placed in (each once), for the library's rows: id, title and status. */
async function testsOf(link: 'part' | 'writing' | 'speaking', ids: string[]) {
  const column = link === 'part' ? sectionItems.partId : link === 'writing' ? sectionItems.writingTaskId : sectionItems.speakingPartId
  const rows = ids.length
    ? await useDb().selectDistinct({ itemId: column, id: tests.id, title: tests.title, status: tests.status }).from(sectionItems)
        .innerJoin(sections, eq(sections.id, sectionItems.sectionId)).innerJoin(tests, eq(tests.id, sections.testId))
        .where(inArray(column, ids)).orderBy(tests.title)
    : []
  const by = new Map<string, { id: string, title: string, status: string }[]>()
  for (const r of rows) by.set(r.itemId!, [...(by.get(r.itemId!) ?? []), { id: r.id, title: r.title, status: r.status }])
  return by
}

/**
 * How many tests an item is placed in. In a plain select `id` must be written out with its table
 * ("writing_tasks"."id"): a bare column in a subquery is read as the subquery's own.
 */
const testsUsing = (link: 'part_id' | 'writing_task_id' | 'speaking_part_id', id: SQLWrapper) =>
  sql<number>`(select count(distinct s.test_id)::int from ${sectionItems} si join ${sections} s on s.id = si.section_id where si.${sql.raw(link)} = ${id})`
/** Tests of an exam: IELTS ones are Academic or General Training. */
const testExamFilter = (value: unknown) => value === 'IELTS'
  ? inArray(tests.module, [...IELTS_MODULES])
  : value === 'MULTILEVEL' ? eq(tests.module, 'MULTILEVEL') : undefined

// ─── Parts ───────────────────────────────────────────────────────────────────────────────

export async function listParts(query: Body, opts: { teacherId?: string | null } = {}) {
  const db = useDb()
  const { page, limit, offset } = paging(query)
  const where = and(
    ownerFilter(parts.teacherId, opts.teacherId, query.owner, query.teacher),
    examFilter(parts.exam, query.exam),
    query.skill ? eq(parts.skill, String(query.skill)) : undefined,
    query.partNumber ? eq(parts.partNumber, Number(query.partNumber)) : undefined,
    query.difficulty ? eq(parts.difficulty, String(query.difficulty)) : undefined,
    query.search?.trim() ? ilike(parts.title, `%${query.search.trim()}%`) : undefined,
    usedFilter('part_id', parts.id, query.used)
  )
  const [rows, [total]] = await Promise.all([
    db.query.parts.findMany({ where, limit, offset, orderBy: [desc(parts.updatedAt)], with: { groups: { with: { items: { columns: { id: true } } } } } }),
    db.select({ n: count() }).from(parts).where(where)
  ])
  const placed = await testsOf('part', rows.map(r => r.id))
  return paged(rows.map(({ groups, passage, ...rest }) => ({
    ...rest,
    audioUrl: sign(rest.audioRef),
    questionCount: groups.reduce((sum, g) => sum + g.items.length, 0),
    types: [...new Set(groups.map(g => g.type))],
    excerpt: passage ? passage.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240) : null,
    tests: placed.get(rest.id) ?? []
  })), total?.n ?? 0, page, limit)
}

async function partRow(id: string) {
  const db = useDb()
  const part = await db.query.parts.findFirst({
    where: eq(parts.id, id),
    with: { groups: { orderBy: (t, { asc }) => [asc(t.position)], with: { items: { orderBy: (t, { asc }) => [asc(t.position), asc(t.number)] } } } }
  })
  if (!part) throw notFound('Part not found')
  return part
}

async function answeredInPart(partId: string) {
  const db = useDb()
  const [row] = await db.select({ n: count() }).from(answers)
    .innerJoin(questionItems, eq(questionItems.id, answers.itemId))
    .innerJoin(questionGroups, eq(questionGroups.id, questionItems.groupId))
    .where(eq(questionGroups.partId, partId))
  return row?.n ?? 0
}

export async function getPart(id: string) {
  const db = useDb()
  const part = await partRow(id)
  const placed = await db.select({ id: tests.id, title: tests.title, status: tests.status })
    .from(sectionItems).innerJoin(sections, eq(sections.id, sectionItems.sectionId)).innerJoin(tests, eq(tests.id, sections.testId))
    .where(eq(sectionItems.partId, id))
  return { ...partView(part, true), tests: placed, answered: await answeredInPart(id) }
}

function checkPartNumber(skill: string, partNumber: number, exam: Exam) {
  const limit = partNumbersOf(exam, skill).length
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > limit) throw bad(`${exam === 'IELTS' ? 'IELTS' : 'Multilevel'} ${skill === 'READING' ? 'Reading' : 'Listening'} has parts 1–${limit}`)
}

export async function createPart(body: Body, userId: string, teacherId: string | null = null) {
  if (body.skill !== 'LISTENING' && body.skill !== 'READING') throw bad('A part is Listening or Reading')
  const exam = examFrom(body.exam)
  checkPartNumber(body.skill, Number(body.partNumber), exam)
  const db = useDb()
  const [part] = await db.insert(parts).values({
    exam, skill: body.skill, partNumber: Number(body.partNumber), title: text(body.title),
    passage: body.skill === 'READING' ? body.passage ?? null : null,
    audioRef: body.skill === 'LISTENING' ? body.audioRef ?? null : null,
    transcriptRef: body.skill === 'LISTENING' ? body.transcriptRef ?? null : null,
    difficulty: body.difficulty ?? null, timeLimitMinutes: body.timeLimitMinutes ?? null, isActive: body.isActive ?? true,
    teacherId, createdById: userId
  }).returning({ id: parts.id })
  return getPart(part!.id)
}

export async function updatePart(id: string, body: Body) {
  const part = await partRow(id)
  if (body.partNumber) checkPartNumber(part.skill, Number(body.partNumber), examFrom(part.exam))
  const db = useDb()
  await db.update(parts).set({
    ...(body.partNumber ? { partNumber: Number(body.partNumber) } : {}),
    ...(body.title !== undefined ? { title: text(body.title) } : {}),
    ...(body.passage !== undefined && part.skill === 'READING' ? { passage: body.passage } : {}),
    ...(body.audioRef !== undefined && part.skill === 'LISTENING' ? { audioRef: body.audioRef } : {}),
    ...(body.transcriptRef !== undefined && part.skill === 'LISTENING' ? { transcriptRef: body.transcriptRef } : {}),
    ...(body.difficulty !== undefined ? { difficulty: body.difficulty } : {}),
    ...(body.timeLimitMinutes !== undefined ? { timeLimitMinutes: body.timeLimitMinutes } : {}),
    ...(body.isActive !== undefined ? { isActive: !!body.isActive } : {})
  }).where(eq(parts.id, id))
  if (body.audioRef !== undefined && part.skill === 'LISTENING') {
    invalidateAudioHealth(part.audioRef)
    invalidateAudioHealth(body.audioRef)
  }
  return getPart(id)
}

/** A part somebody has answered is hidden rather than deleted, so their results keep their questions. */
/** How many tests an item is placed in (a delete never takes one out of a test). */
async function testsPlacedIn(column: typeof sectionItems.partId | typeof sectionItems.writingTaskId | typeof sectionItems.speakingPartId, id: string) {
  const [row] = await useDb().select({ n: sql<number>`count(distinct ${sections.testId})::int` }).from(sectionItems)
    .innerJoin(sections, eq(sections.id, sectionItems.sectionId)).where(eq(column, id))
  return row?.n ?? 0
}
const inTestsConflict = (n: number) => conflict(`It is in ${n} test${n === 1 ? '' : 's'}: take it out first`)

/** A part in a test, or with answers, is kept and made inactive: no test loses it, results stay true. */
export async function deletePart(id: string) {
  await partRow(id)
  const db = useDb()
  if (await testsPlacedIn(sectionItems.partId, id) || await answeredInPart(id)) {
    await db.update(parts).set({ isActive: false }).where(eq(parts.id, id))
    return { deleted: false, archived: true }
  }
  await db.delete(parts).where(eq(parts.id, id))
  return { deleted: true }
}

// ─── Question groups ─────────────────────────────────────────────────────────────────────

interface GroupBody {
  type: string
  instruction?: string | null
  context?: string | null
  content?: Record<string, any>
  explanation?: string | null
  position?: number
  items: { id?: string, number: number, prompt?: string | null, acceptedAnswers: string[], explanation?: string | null, evidence?: string | null, points?: number }[]
}

function checkGroup(body: GroupBody) {
  if (!body || !IELTS_QUESTION_TYPES[body.type]) throw bad('Unknown question type')
  if (!Array.isArray(body.items) || !body.items.length) throw bad('A group needs at least one question')
  const numbers = body.items.map(item => Number(item.number))
  if (numbers.some(n => !Number.isInteger(n) || n < 1)) throw bad('Every question needs a number')
  const doubled = numbers.filter((n, i) => numbers.indexOf(n) !== i)
  if (doubled.length) throw bad(`Questions ${[...new Set(doubled)].join(', ')} appear twice`)
  const kind = kindOf(body.type)
  const keyed = [...(body.content?.options ?? []), ...(body.content?.headings ?? [])]
  const keys = new Set(keyed.map((o: any) => String(o?.key ?? '').trim().toLowerCase()).filter(Boolean))
  if ((kind === 'CHOICE' || kind === 'MULTI') && keys.size) {
    for (const item of body.items) {
      for (const answer of alternativesOf(item.acceptedAnswers)) {
        if (!keys.has(answer.trim().toLowerCase())) throw bad(`Question ${item.number}: "${answer}" is not one of the options`)
      }
    }
  }
  if (kind === 'TFNG' || kind === 'YNNG') {
    const allowed = kind === 'TFNG' ? ['true', 'false', 'not given'] : ['yes', 'no', 'not given']
    for (const item of body.items) {
      for (const answer of item.acceptedAnswers ?? []) {
        if (!allowed.includes(String(answer).trim().toLowerCase())) throw bad(`Question ${item.number}: the answer is ${allowed.join(' / ').toUpperCase()}`)
      }
    }
  }
}

/** Numbers must not collide with another group of the same part. */
async function checkNumbersFree(partId: string, numbers: number[], exceptGroupId?: string) {
  const db = useDb()
  const taken = await db.select({ number: questionItems.number }).from(questionItems)
    .innerJoin(questionGroups, eq(questionGroups.id, questionItems.groupId))
    .where(and(eq(questionGroups.partId, partId), inArray(questionItems.number, numbers), exceptGroupId ? ne(questionGroups.id, exceptGroupId) : undefined))
  if (taken.length) throw bad(`Questions ${[...new Set(taken.map(t => t.number))].join(', ')} are already in this part`)
}

const itemValues = (item: GroupBody['items'][number], index: number) => ({
  number: Number(item.number), position: index + 1, prompt: item.prompt ?? null,
  acceptedAnswers: alternativesOf(item.acceptedAnswers).map(a => a.trim()).filter(Boolean),
  explanation: item.explanation ?? null, evidence: item.evidence ?? null, points: item.points ?? 1
})

export async function createGroup(partId: string, body: GroupBody) {
  checkGroup(body)
  await partRow(partId)
  await checkNumbersFree(partId, body.items.map(item => Number(item.number)))
  const db = useDb()
  await db.transaction(async (tx) => {
    const [last] = await tx.select({ n: max(questionGroups.position) }).from(questionGroups).where(eq(questionGroups.partId, partId))
    const [group] = await tx.insert(questionGroups).values({
      partId, position: body.position ?? (last?.n ?? 0) + 1, type: body.type, instruction: body.instruction ?? null,
      context: body.context ?? null, content: body.content ?? {}, explanation: body.explanation ?? null
    }).returning({ id: questionGroups.id })
    await tx.insert(questionItems).values(body.items.map((item, i) => ({ ...itemValues(item, i), groupId: group!.id })))
  })
  return getPart(partId)
}

/** Saves a group as the editor holds it. Items are matched by id; one somebody answered is never dropped. */
export async function updateGroup(groupId: string, body: GroupBody) {
  checkGroup(body)
  const db = useDb()
  const group = await db.query.questionGroups.findFirst({ where: eq(questionGroups.id, groupId), with: { items: true } })
  if (!group) throw notFound('Question group not found')
  await checkNumbersFree(group.partId, body.items.map(item => Number(item.number)), groupId)
  const kept = new Set(body.items.map(item => item.id).filter(Boolean))
  const dropped = group.items.filter(item => !kept.has(item.id)).map(item => item.id)
  if (dropped.length) {
    const [used] = await db.select({ n: count() }).from(answers).where(inArray(answers.itemId, dropped))
    if (used?.n) throw conflict('Candidates answered the questions being removed. Edit them instead of removing them.')
  }
  await db.transaction(async (tx) => {
    await tx.update(questionGroups).set({
      type: body.type, instruction: body.instruction ?? null, context: body.context ?? null,
      content: body.content ?? {}, explanation: body.explanation ?? null, ...(body.position ? { position: body.position } : {})
    }).where(eq(questionGroups.id, groupId))
    if (dropped.length) await tx.delete(questionItems).where(inArray(questionItems.id, dropped))
    const existing = new Set(group.items.map(item => item.id))
    for (const [index, item] of body.items.entries()) {
      const values = itemValues(item, index)
      if (item.id && existing.has(item.id)) await tx.update(questionItems).set(values).where(eq(questionItems.id, item.id))
      else await tx.insert(questionItems).values({ ...values, groupId })
    }
  })
  return getPart(group.partId)
}

export async function deleteGroup(groupId: string) {
  const db = useDb()
  const group = await db.query.questionGroups.findFirst({ where: eq(questionGroups.id, groupId) })
  if (!group) throw notFound('Question group not found')
  const [used] = await db.select({ n: count() }).from(answers).innerJoin(questionItems, eq(questionItems.id, answers.itemId)).where(eq(questionItems.groupId, groupId))
  if (used?.n) throw conflict('Candidates answered these questions')
  await db.delete(questionGroups).where(eq(questionGroups.id, groupId))
  return getPart(group.partId)
}

export async function reorderGroups(partId: string, ids: string[]) {
  const part = await partRow(partId)
  const own = new Set(part.groups.map(group => group.id))
  if (!Array.isArray(ids) || ids.length !== own.size || ids.some(id => !own.has(id))) throw bad('The list of groups is incomplete')
  const db = useDb()
  await db.transaction(async (tx) => {
    for (const [index, id] of ids.entries()) await tx.update(questionGroups).set({ position: index + 1 }).where(eq(questionGroups.id, id))
  })
  return getPart(partId)
}

// ─── Writing tasks ───────────────────────────────────────────────────────────────────────

export async function listWritingTasks(query: Body, opts: { teacherId?: string | null } = {}) {
  const db = useDb()
  const { page, limit, offset } = paging(query)
  const search = query.search?.trim()
  const where = and(
    ownerFilter(writingTasks.teacherId, opts.teacherId, query.owner, query.teacher),
    examFilter(writingTasks.exam, query.exam),
    query.taskNumber ? eq(writingTasks.taskNumber, Number(query.taskNumber)) : undefined,
    search ? or(ilike(writingTasks.title, `%${search}%`), ilike(writingTasks.prompt, `%${search}%`)) : undefined,
    usedFilter('writing_task_id', writingTasks.id, query.used)
  )
  const [rows, [total]] = await Promise.all([
    db.select({
      task: writingTasks,
      essays: sql<number>`(select count(*)::int from ${essays} e where e.task_id = "writing_tasks"."id")`,
      inTests: testsUsing('writing_task_id', sql`"writing_tasks"."id"`)
    })
      .from(writingTasks).where(where).orderBy(desc(writingTasks.updatedAt)).limit(limit).offset(offset),
    db.select({ n: count() }).from(writingTasks).where(where)
  ])
  const placed = await testsOf('writing', rows.map(r => r.task.id))
  return paged(rows.map(r => ({ ...writingTaskView(r.task), essays: r.essays, inTests: r.inTests, tests: placed.get(r.task.id) ?? [] })), total?.n ?? 0, page, limit)
}

async function writingTaskRow(id: string) {
  const db = useDb()
  const [task] = await db.select().from(writingTasks).where(eq(writingTasks.id, id)).limit(1)
  if (!task) throw notFound('Writing task not found')
  return task
}

export const getWritingTask = async (id: string) => writingTaskView(await writingTaskRow(id))

function checkTaskNumber(n: number, exam: Exam) {
  const numbers = partNumbersOf(exam, 'WRITING')
  if (!numbers.includes(n)) throw bad(`Writing tasks are ${numbers.map(x => `${x} (${taskName(exam, x)})`).join(', ')}`)
}

export async function createWritingTask(body: Body, userId: string, teacherId: string | null = null) {
  const exam = examFrom(body.exam)
  checkTaskNumber(Number(body.taskNumber), exam)
  if (!text(body.prompt)) throw bad('The task needs its question')
  const db = useDb()
  const [task] = await db.insert(writingTasks).values({
    exam, taskNumber: Number(body.taskNumber), module: body.module ?? null, title: text(body.title), prompt: body.prompt,
    imageRef: body.imageRef ?? null, minWords: body.minWords ?? null, suggestedMinutes: body.suggestedMinutes ?? null,
    teacherId, createdById: userId
  }).returning({ id: writingTasks.id })
  return getWritingTask(task!.id)
}

export async function updateWritingTask(id: string, body: Body) {
  const task = await writingTaskRow(id)
  if (body.taskNumber !== undefined) checkTaskNumber(Number(body.taskNumber), examFrom(task.exam))
  const db = useDb()
  await db.update(writingTasks).set({
    taskNumber: optional(body.taskNumber === undefined ? undefined : Number(body.taskNumber), task.taskNumber),
    title: body.title !== undefined ? text(body.title) : task.title,
    prompt: optional(body.prompt, task.prompt),
    imageRef: optional(body.imageRef, task.imageRef),
    minWords: optional(body.minWords, task.minWords),
    suggestedMinutes: optional(body.suggestedMinutes, task.suggestedMinutes)
  }).where(eq(writingTasks.id, id))
  return getWritingTask(id)
}

export async function deleteWritingTask(id: string) {
  await writingTaskRow(id)
  const placed = await testsPlacedIn(sectionItems.writingTaskId, id)
  if (placed) throw inTestsConflict(placed)
  const db = useDb()
  const [used] = await db.select({ n: count() }).from(essays).where(eq(essays.taskId, id))
  if (used?.n) throw conflict('Essays were written to this task: it cannot be deleted')
  await db.delete(writingTasks).where(eq(writingTasks.id, id))
  return { deleted: true }
}

// ─── Speaking parts ──────────────────────────────────────────────────────────────────────

export async function listSpeakingParts(query: Body, opts: { teacherId?: string | null } = {}) {
  const db = useDb()
  const { page, limit, offset } = paging(query)
  const search = query.search?.trim()
  const where = and(
    ownerFilter(speakingParts.teacherId, opts.teacherId, query.owner, query.teacher),
    examFilter(speakingParts.exam, query.exam),
    query.partNumber ? eq(speakingParts.partNumber, Number(query.partNumber)) : undefined,
    search ? or(ilike(speakingParts.title, `%${search}%`), ilike(speakingParts.cueCard, `%${search}%`)) : undefined,
    usedFilter('speaking_part_id', speakingParts.id, query.used)
  )
  const [rows, [total]] = await Promise.all([
    db.query.speakingParts.findMany({
      where, limit, offset, orderBy: [desc(speakingParts.updatedAt)],
      with: { questions: { orderBy: (t, { asc }) => [asc(t.position)] } },
      extras: { inTests: testsUsing('speaking_part_id', speakingParts.id).as('in_tests') }
    }),
    db.select({ n: count() }).from(speakingParts).where(where)
  ])
  const placed = await testsOf('speaking', rows.map(r => r.id))
  return paged(rows.map(r => ({ ...speakingPartView(r, true), tests: placed.get(r.id) ?? [] })), total?.n ?? 0, page, limit)
}

export async function getSpeakingPart(id: string) {
  const db = useDb()
  const part = await db.query.speakingParts.findFirst({ where: eq(speakingParts.id, id), with: { questions: { orderBy: (t, { asc }) => [asc(t.position)] } } })
  if (!part) throw notFound('Speaking part not found')
  return speakingPartView(part, true)
}

export async function saveSpeakingPart(id: string | null, body: Body, userId: string, teacherId: string | null = null) {
  const partNumber = Number(body.partNumber)
  // A part keeps the exam it was written for; a new one takes the one asked for.
  const exam = id ? examFrom((await getSpeakingPart(id)).exam) : examFrom(body.exam)
  const numbers = partNumbersOf(exam, 'SPEAKING')
  if (!numbers.includes(partNumber)) throw bad(`Speaking parts are ${numbers.map(x => `${x} (${speakingPartName(exam, x)})`).join(', ')}`)
  const where = text(body.title) ?? `Speaking ${speakingPartName(exam, partNumber)}`
  // Questions are text, or text with the examiner's audio and a sample answer (speaking-import.ts).
  const extras = await storeSpeakingAudio(partExtrasOf(body, where), `speaking-${partNumber}-audio`)
  const values = {
    partNumber, title: text(body.title), cueCard: body.cueCard ?? null, imageRef: body.imageRef ?? null,
    prepSeconds: body.prepSeconds ?? null, speakSeconds: body.speakSeconds ?? null, ...extras
  }
  const questions = await Promise.all(speakingQuestionsOf(body.questions, where).map((q, i) => storeSpeakingAudio(q, `speaking-${partNumber}-q${i + 1}-audio`)))
  const rowsOf = (partId: string) => questions.map((q, i) => ({ partId, ...q, position: i + 1 }))
  const db = useDb()
  const saved = await db.transaction(async (tx) => {
    if (id) {
      await getSpeakingPart(id)
      await tx.update(speakingParts).set(values).where(eq(speakingParts.id, id))
      await tx.delete(speakingQuestions).where(eq(speakingQuestions.partId, id))
      if (questions.length) await tx.insert(speakingQuestions).values(rowsOf(id))
      return id
    }
    const [part] = await tx.insert(speakingParts).values({ ...values, exam, teacherId, createdById: userId }).returning({ id: speakingParts.id })
    if (questions.length) await tx.insert(speakingQuestions).values(rowsOf(part!.id))
    return part!.id
  })
  return getSpeakingPart(saved)
}

export async function deleteSpeakingPart(id: string) {
  await getSpeakingPart(id)
  const placed = await testsPlacedIn(sectionItems.speakingPartId, id)
  if (placed) throw inTestsConflict(placed)
  const db = useDb()
  const [used] = await db.select({ n: count() }).from(speakingResponses).where(eq(speakingResponses.partId, id))
  if (used?.n) throw conflict('Candidates recorded answers to this part: it cannot be deleted')
  await db.delete(speakingParts).where(eq(speakingParts.id, id))
  return { deleted: true }
}

// ─── Tests ───────────────────────────────────────────────────────────────────────────────

const SKILL_NAMES = ['LISTENING', 'READING', 'WRITING', 'SPEAKING']

/**
 * The catalogue's filters on tests: has a section in a skill, has questions of a type, is a full
 * test (all four skills), free or premium.
 */
function catalogFilters(query: Body) {
  const skill = SKILL_NAMES.includes(String(query.skill)) ? String(query.skill) : null
  const type = query.type && IELTS_QUESTION_TYPES[String(query.type)] ? String(query.type) : null
  return [
    testExamFilter(query.exam),
    isIeltsModule(query.module) ? eq(tests.module, String(query.module)) : undefined,
    skill ? sql`exists (select 1 from ${sections} s join ${sectionItems} si on si.section_id = s.id where s.test_id = ${tests.id} and s.skill = ${skill})` : undefined,
    type ? sql`exists (select 1 from ${sections} s join ${sectionItems} si on si.section_id = s.id join ${questionGroups} g on g.part_id = si.part_id where s.test_id = ${tests.id} and g.type = ${type})` : undefined,
    query.access === 'FREE' || query.access === 'PREMIUM' ? eq(tests.access, String(query.access)) : undefined
  ]
}

/**
 * The catalogue's order: by the numbers in the title, the first (a book: Cambridge 18) then the last
 * (its test: Test 3), so Test 2 comes before Test 10 and Tests 1–21 run in order; tests without a
 * number after them, then the newest first.
 */
const PINNED_FIRST = sql`${tests.pinnedAt} desc nulls last`
/** Where an admin put it (Catalogue order); tests not arranged yet come first, so new ones show. */
const ARRANGED = sql`${tests.sortOrder} asc nulls first`
const BY_NUMBER = [
  sql`(substring(${tests.title} from '(\\d+)'))::numeric asc nulls last`,
  sql`(substring(${tests.title} from '(\\d+)\\D*$'))::numeric asc nulls last`,
  desc(tests.publishedAt)
]

/** A full test: it has all four skills, each with something in it. */
const FULL_TEST = sql`(select count(distinct s.skill) from ${sections} s where s.test_id = ${tests.id} and exists (select 1 from ${sectionItems} si where si.section_id = s.id)) = 4`
const wantsFull = (query: Body) => query.full === '1' || query.full === 'true'
/** ?full=0: tests not full yet (a skill missing, or a section with nothing in it); the builder's filter. */
const wantsPartial = (query: Body) => query.full === '0' || query.full === 'false'
const wantsAudio = (query: Body) => query.audio === '1' || query.audio === 'true'
/** SQL pre-filter: test has a Listening section with at least one non-empty section or part audio URL. */
const HAS_LISTENING_AUDIO_SQL = sql`exists (
  select 1 from ${sections} s
  where s.test_id = ${tests.id} and s.skill = 'LISTENING'
    and exists (select 1 from ${sectionItems} si where si.section_id = s.id)
    and (
      coalesce(trim(s.audio_ref), '') <> ''
      or exists (
        select 1 from ${sectionItems} si
        join ${parts} p on p.id = si.part_id
        where si.section_id = s.id and coalesce(trim(p.audio_ref), '') <> ''
      )
    )
)`

function audioSummaryOfTest(row: any, playable: ReadonlyMap<string, boolean>) {
  const listening = (row.sections ?? []).find((s: any) => s.skill === 'LISTENING')
  const partItems = listening ? (listening.items ?? []).filter((i: any) => i.part) : []
  return computeListeningAudioStatus(
    !!listening && partItems.length > 0,
    listening?.audioRef,
    partItems.map((i: any) => i.part?.audioRef),
    playable
  )
}

function collectTestAudioUrls(rows: any[]): string[] {
  const urls: string[] = []
  for (const row of rows) {
    const listening = (row.sections ?? []).find((s: any) => s.skill === 'LISTENING')
    if (!listening) continue
    if (listening.audioRef) urls.push(listening.audioRef)
    for (const item of listening.items ?? []) {
      if (item.part?.audioRef) urls.push(item.part.audioRef)
    }
  }
  return urls
}

/**
 * The parts of published tests, each to practise on its own: Listening and Reading parts, Writing
 * tasks and Speaking parts, with what they hold. Filtered by skill, number, question type, audio playability and words.
 */
export async function listPracticeParts(query: Body) {
  const db = useDb()
  const { page, limit, offset } = paging(query, 60)
  const skill = SKILL_NAMES.includes(String(query.skill)) ? String(query.skill) : null
  const number = Number(query.part) || null
  const type = query.type && IELTS_QUESTION_TYPES[String(query.type)] ? String(query.type) : null
  const search = query.search?.trim()
  const audioOnly = wantsAudio(query)
  const itemNo = sql<number>`coalesce(${parts.partNumber}, ${writingTasks.taskNumber}, ${speakingParts.partNumber})`
  const where = and(
    eq(tests.status, 'PUBLISHED'),
    eq(tests.visibility, 'PUBLIC'),
    testExamFilter(query.exam),
    audioOnly ? eq(sections.skill, 'LISTENING') : (skill ? eq(sections.skill, skill) : undefined),
    audioOnly ? sql`coalesce(trim(${parts.audioRef}), '') <> ''` : undefined,
    number ? sql`${itemNo} = ${number}` : undefined,
    type ? sql`exists (select 1 from ${questionGroups} g where g.part_id = ${sectionItems.partId} and g.type = ${type})` : undefined,
    query.access === 'FREE' || query.access === 'PREMIUM' ? eq(tests.access, String(query.access)) : undefined,
    search ? or(ilike(parts.title, `%${search}%`), ilike(writingTasks.title, `%${search}%`), ilike(speakingParts.title, `%${search}%`), ilike(tests.title, `%${search}%`)) : undefined
  )
  const base = () => db.select().from(sectionItems)
    .innerJoin(sections, eq(sections.id, sectionItems.sectionId))
    .innerJoin(tests, eq(tests.id, sections.testId))
    .leftJoin(parts, eq(parts.id, sectionItems.partId))
    .leftJoin(writingTasks, eq(writingTasks.id, sectionItems.writingTaskId))
    .leftJoin(speakingParts, eq(speakingParts.id, sectionItems.speakingPartId))

  let rows: Awaited<ReturnType<typeof base>>
  let totalCount: number
  let playable: Map<string, boolean>

  if (audioOnly) {
    const candidates = await base().where(where).orderBy(ARRANGED, desc(tests.publishedAt), sections.position, sectionItems.position)
    playable = await checkAudioUrls(candidates.map(r => r.parts?.audioRef))
    const verified = candidates.filter((r) => {
      const ref = (r.parts?.audioRef ?? '').trim()
      return !!ref && playable.get(ref) === true
    })
    totalCount = verified.length
    rows = verified.slice(offset, offset + limit)
  } else {
    const [pageRows, [total]] = await Promise.all([
      base().where(where).orderBy(ARRANGED, desc(tests.publishedAt), sections.position, sectionItems.position).limit(limit).offset(offset),
      db.select({ n: count() }).from(sectionItems)
        .innerJoin(sections, eq(sections.id, sectionItems.sectionId))
        .innerJoin(tests, eq(tests.id, sections.testId))
        .leftJoin(parts, eq(parts.id, sectionItems.partId))
        .leftJoin(writingTasks, eq(writingTasks.id, sectionItems.writingTaskId))
        .leftJoin(speakingParts, eq(speakingParts.id, sectionItems.speakingPartId))
        .where(where)
    ])
    rows = pageRows
    totalCount = total?.n ?? 0
    const urls = rows.filter(r => r.sections.skill === 'LISTENING').flatMap(r => [r.parts?.audioRef, r.sections.audioRef])
    playable = await checkAudioUrls(urls)
  }

  // What each Listening or Reading part asks: its question types and how many questions.
  const partIds = rows.map(r => r.parts?.id).filter((id): id is string => !!id)
  const groups = partIds.length
    ? await db.select({ partId: questionGroups.partId, type: questionGroups.type, n: count(questionItems.id) }).from(questionGroups)
        .leftJoin(questionItems, eq(questionItems.groupId, questionGroups.id))
        .where(inArray(questionGroups.partId, partIds)).groupBy(questionGroups.partId, questionGroups.type)
    : []
  const items = rows.map((r) => {
    const own = groups.filter(g => g.partId === r.parts?.id)
    const isListening = r.sections.skill === 'LISTENING' && !!r.parts
    const partRef = (r.parts?.audioRef ?? '').trim()
    const secRef = (r.sections.audioRef ?? '').trim()
    const audioAvailable = isListening ? (!!partRef && playable.get(partRef) === true) : undefined
    const audioBroken = isListening ? (!!partRef && playable.get(partRef) !== true) : undefined
    const wholeSectionPlayable = isListening ? (!!secRef && playable.get(secRef) === true) : undefined
    return {
      id: r.section_items.id,
      skill: r.sections.skill,
      number: r.parts?.partNumber ?? r.writing_tasks?.taskNumber ?? r.speaking_parts?.partNumber ?? null,
      title: r.parts?.title ?? r.writing_tasks?.title ?? r.speaking_parts?.title ?? null,
      questions: own.reduce((n, g) => n + g.n, 0),
      types: [...new Set(own.map(g => g.type))],
      exam: examOfModule(r.tests.module),
      minWords: r.writing_tasks ? minimumWordsFor(r.writing_tasks) : null,
      /** A Listening part with no recording of its own: sat only in the whole Listening test. */
      noAudio: isListening && !partRef,
      audioAvailable,
      audioBroken,
      wholeSectionPlayable,
      test: { id: r.tests.id, slug: r.tests.slug, title: r.tests.title, access: r.tests.access, module: r.tests.module }
    }
  })
  return paged(items, totalCount, page, limit)
}

export async function listTests(query: Body, opts: { publishedOnly?: boolean, teacherId?: string | null, includeOwnTeacherId?: string | null, includeAllVisibility?: boolean } = {}) {
  const db = useDb()
  const { page, limit, offset } = paging(query, opts.publishedOnly ? 60 : 100)
  const search = query.search?.trim()
  const audioOnly = !!opts.publishedOnly && wantsAudio(query)
  const visibilityCond = opts.publishedOnly
    ? opts.includeAllVisibility
      ? undefined
      : opts.includeOwnTeacherId
        ? or(eq(tests.visibility, 'PUBLIC'), eq(tests.teacherId, opts.includeOwnTeacherId))
        : eq(tests.visibility, 'PUBLIC')
    : ownerFilter(tests.teacherId, opts.teacherId, query.owner, query.teacher)
  const others = and(
    opts.publishedOnly ? eq(tests.status, 'PUBLISHED') : query.status ? eq(tests.status, String(query.status)) : ne(tests.status, 'ARCHIVED'),
    visibilityCond,
    query.mode ? eq(tests.mode, String(query.mode)) : undefined,
    query.category ? eq(tests.category, String(query.category)) : undefined,
    search ? or(ilike(tests.title, `%${search}%`), ilike(tests.description, `%${search}%`)) : undefined,
    ...catalogFilters(query)
  )
  const baseWhere = wantsFull(query) ? and(others, FULL_TEST) : wantsPartial(query) ? and(others, sql`not ${FULL_TEST}`) : others
  const where = audioOnly ? and(baseWhere, HAS_LISTENING_AUDIO_SQL) : baseWhere
  const testWith = { sections: { orderBy: (t: any, { asc }: any) => [asc(t.position)], with: { items: { with: { part: { with: { groups: { with: { items: { columns: { id: true } } } } } } } } } } }

  let rows: any[]
  let totalCount: number
  let fullCount: number
  let categories: Array<{ c: string | null }>
  let playable = new Map<string, boolean>()

  if (audioOnly) {
    const [candidates, cats] = await Promise.all([
      db.query.tests.findMany({
        where,
        orderBy: [ARRANGED, PINNED_FIRST, ...BY_NUMBER],
        with: testWith as any
      }),
      db.selectDistinct({ c: tests.category }).from(tests)
        .where(and(eq(tests.status, 'PUBLISHED'), visibilityCond, testExamFilter(query.exam), isIeltsModule(query.module) ? eq(tests.module, String(query.module)) : undefined, sql`${tests.category} is not null`))
    ])
    playable = await checkAudioUrls(collectTestAudioUrls(candidates))
    const verified = (candidates as any[]).filter(row => audioSummaryOfTest(row, playable).audioPlayable)
    totalCount = verified.length
    fullCount = verified.filter(row => new Set((row.sections ?? []).filter((s: any) => (s.items?.length ?? 0) > 0).map((s: any) => s.skill)).size === 4).length
    rows = verified.slice(offset, offset + limit)
    categories = cats
  } else {
    const [pageRows, [total], [full], cats] = await Promise.all([
      db.query.tests.findMany({
        where, limit, offset,
        orderBy: opts.publishedOnly ? [ARRANGED, PINNED_FIRST, ...BY_NUMBER] : [PINNED_FIRST, desc(tests.updatedAt)],
        with: testWith as any
      }),
      db.select({ n: count() }).from(tests).where(where),
      // How many of the tests the other filters allow are full tests, for the catalogue's switch.
      db.select({ n: count() }).from(tests).where(and(others, FULL_TEST)),
      // The categories the exam's published tests come in, for the catalogue's filter.
      opts.publishedOnly
        ? db.selectDistinct({ c: tests.category }).from(tests)
            .where(and(eq(tests.status, 'PUBLISHED'), visibilityCond, testExamFilter(query.exam), isIeltsModule(query.module) ? eq(tests.module, String(query.module)) : undefined, sql`${tests.category} is not null`))
        : Promise.resolve([])
    ])
    rows = pageRows
    totalCount = total?.n ?? 0
    fullCount = full?.n ?? 0
    categories = cats
    if (opts.publishedOnly && rows.length) {
      playable = await checkAudioUrls(collectTestAudioUrls(rows))
    }
  }

  const counts = !opts.publishedOnly && rows.length
    ? new Map((await db.select({ testId: attempts.testId, n: count() }).from(attempts).where(inArray(attempts.testId, rows.map(r => r.id))).groupBy(attempts.testId)).map(r => [r.testId, r.n]))
    : new Map()
  const teacherIds = !opts.publishedOnly
    ? [...new Set(rows.map(r => r.teacherId).filter((id): id is string => !!id))]
    : []
  const teacherMap = teacherIds.length
    ? new Map((await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, teacherIds))).map(u => [u.id, u.name || u.email || 'Teacher']))
    : new Map<string, string>()
  const missingMapImagesOf = (row: any) => {
    let n = 0
    for (const s of row.sections ?? []) {
      for (const item of s.items ?? []) {
        for (const g of item.part?.groups ?? []) {
          if (g.type !== 'PLAN_MAP_LABELLING') continue
          const c = (g.content ?? {}) as Record<string, unknown>
          const hasImg = (typeof c.image === 'string' && c.image.trim().length > 0)
            || (typeof c.imageUrl === 'string' && c.imageUrl.trim().length > 0)
            || /<img[^>]+src=["'][^"']+["']/i.test(String(g.context ?? ''))
          if (!hasImg) n++
        }
      }
    }
    return n
  }
  return {
    ...paged(rows.map(row => ({
      ...testSummary(row),
      ...(opts.publishedOnly
        ? audioSummaryOfTest(row, playable)
        : {
            attempts: counts.get(row.id) ?? 0,
            teacherName: row.teacherId ? (teacherMap.get(row.teacherId) ?? 'Teacher') : null,
            missingMapImages: missingMapImagesOf(row)
          })
    })), totalCount, page, limit),
    fullTests: fullCount,
    ...(opts.publishedOnly ? { categories: CATEGORIES.filter(c => categories.some(r => r.c === c)) } : {})
  }
}

/** The whole test as its author edits it: every section, item and key. */
export async function getTest(id: string) {
  const db = useDb()
  const test = await loadTest({ id })
  const [[row], audience, teacherRows] = await Promise.all([
    db.select({ n: count() }).from(attempts).where(eq(attempts.testId, id)),
    testAudienceOf(id),
    test.teacherId
      ? db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, test.teacherId)).limit(1)
      : Promise.resolve([])
  ])
  const teacherName = test.teacherId ? (teacherRows[0]?.name || teacherRows[0]?.email || 'Teacher') : null
  return { ...testView(test, true), attempts: row?.n ?? 0, readiness: readiness(test), audience, teacherName }
}

const MODES = ['PRACTICE', 'MOCK']
// The builder's categories (CATEGORY_ITEMS): Multilevel samples and books, IELTS's Cambridge books and pre-tests.
const CATEGORIES = ['AUTHENTIC', 'CAMBRIDGE', 'OFFICIAL', 'BOOK', 'PRE_TEST', 'CUSTOM', 'PREDICTION']
/** A prediction's exam month, YYYY-MM; null when not one. */
const monthFrom = (value: unknown) => (typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : null)
/** MULTILEVEL, or an IELTS module (ACADEMIC, GENERAL_TRAINING). */
const moduleFrom = (value: unknown) => (isIeltsModule(value) ? value : 'MULTILEVEL')

export async function createTest(body: Body, userId: string, teacherId: string | null = null) {
  const title = text(body.title)
  if (!title) throw bad('The test needs a title')
  const db = useDb()
  const visibility = teacherId ? 'PRIVATE' : (body.visibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC')
  // Prediction tests are the platform's, and always premium (pages/predictions.vue).
  const category = CATEGORIES.includes(body.category) && !(teacherId && body.category === 'PREDICTION') ? body.category : null
  const access = teacherId ? 'FREE' : (body.access === 'PREMIUM' || category === 'PREDICTION' ? 'PREMIUM' : 'FREE')
  const [test] = await db.insert(tests).values({
    module: moduleFrom(body.module),
    slug: await uniqueSlug(title), title, description: text(body.description),
    mode: MODES.includes(body.mode) ? body.mode : 'PRACTICE',
    access,
    visibility,
    teacherId,
    category,
    predictionMonth: category === 'PREDICTION' ? monthFrom(body.predictionMonth) : null,
    source: text(body.source), createdById: userId
  }).returning({ id: tests.id })
  return getTest(test!.id)
}

export async function updateTest(id: string, body: Body, opts: { isAdmin?: boolean } = {}) {
  const test = await loadTest({ id })
  const db = useDb()
  const title = body.title !== undefined ? text(body.title) : test.title
  if (!title) throw bad('The test needs a title')
  const slug = body.slug !== undefined && text(body.slug) ? slugify(body.slug) : test.slug
  if (slug !== test.slug) {
    const [taken] = await db.select({ id: tests.id }).from(tests).where(and(eq(tests.slug, slug), ne(tests.id, id))).limit(1)
    if (taken) throw conflict('Another test already uses this address')
  }
  // Academic and General Training swap freely; moving to the other exam only while the test is empty
  // (its parts are numbered and scored for the exam it is).
  const module = body.module !== undefined ? moduleFrom(body.module) : test.module
  if (examOfModule(module) !== examOfModule(test.module) && test.sections.some((s: any) => s.items?.length)) {
    throw bad('Empty the test first: its parts are written for the other exam')
  }
  // Only admins may change access (FREE/PREMIUM) or visibility (PUBLIC/PRIVATE).
  const isAdmin = opts.isAdmin ?? false
  const category = body.category === null ? null : CATEGORIES.includes(body.category) && (isAdmin || body.category !== 'PREDICTION') ? body.category : test.category
  const access = category === 'PREDICTION' ? 'PREMIUM' : isAdmin && (body.access === 'PREMIUM' || body.access === 'FREE') ? body.access : test.access
  const predictionMonth = category !== 'PREDICTION' ? null : body.predictionMonth !== undefined ? monthFrom(body.predictionMonth) : (test as { predictionMonth?: string | null }).predictionMonth ?? null
  const visibility = isAdmin && (body.visibility === 'PUBLIC' || body.visibility === 'PRIVATE') ? body.visibility : test.visibility
  const pinnedAt = typeof body.pinned === 'boolean' ? (body.pinned ? (test.pinnedAt ?? new Date()) : null) : test.pinnedAt
  await db.update(tests).set({
    title, slug, module,
    description: body.description !== undefined ? text(body.description) : test.description,
    mode: MODES.includes(body.mode) ? body.mode : test.mode,
    access,
    visibility,
    pinnedAt,
    category,
    predictionMonth,
    source: body.source !== undefined ? text(body.source) : test.source
  }).where(eq(tests.id, id))
  if (body.mode && body.mode !== test.mode && test.status === 'PUBLISHED') {
    const check = readiness(await loadTest({ id }))
    if (check.errors.length) {
      await db.update(tests).set({ mode: test.mode }).where(eq(tests.id, id))
      throw createError({ statusCode: 400, message: 'The test does not fit this mode', data: { errors: check.errors } })
    }
  }
  return getTest(id)
}

export async function setStatus(id: string, status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED') {
  const test = await loadTest({ id })
  if (status === 'PUBLISHED') {
    const check = readiness(test)
    if (check.errors.length) throw createError({ statusCode: 400, message: 'The test is not ready yet', data: { errors: check.errors } })
  }
  const db = useDb()
  await db.update(tests).set({ status, ...(status === 'PUBLISHED' ? { publishedAt: test.publishedAt ?? new Date() } : {}) }).where(eq(tests.id, id))
  return getTest(id)
}

/** A test somebody sat is archived instead, so their results keep it. */
export async function deleteTest(id: string) {
  await loadTest({ id })
  const db = useDb()
  const [used] = await db.select({ n: count() }).from(attempts).where(eq(attempts.testId, id))
  if (used?.n) throw conflict('Candidates sat this test: archive it instead of deleting it')
  await db.delete(tests).where(eq(tests.id, id))
  return { deleted: true }
}

/** A copy to change freely: the same library items, in new sections, as a draft. */
export async function duplicateTest(id: string, userId: string, teacherId: string | null = null) {
  const source = await loadTest({ id })
  const title = `${source.title} (copy)`.slice(0, 300)
  const db = useDb()
  const ownerId = teacherId ?? source.teacherId ?? null
  const visibility = teacherId ? 'PRIVATE' : (source.visibility ?? 'PUBLIC')
  const access = teacherId ? 'FREE' : source.access
  const copyId = await db.transaction(async (tx) => {
    const [test] = await tx.insert(tests).values({
      slug: await uniqueSlug(title), title, description: source.description, mode: source.mode, access,
      visibility, teacherId: ownerId,
      category: source.category, module: source.module, source: source.source, createdById: userId
    }).returning({ id: tests.id })
    for (const section of source.sections) {
      const [created] = await tx.insert(sections).values({
        testId: test!.id, skill: section.skill, position: section.position, title: section.title, instructions: section.instructions,
        durationSeconds: section.durationSeconds, audioRef: section.audioRef, settings: section.settings
      }).returning({ id: sections.id })
      if (section.items.length) {
        await tx.insert(sectionItems).values(section.items.map((item: any) => ({
          sectionId: created!.id, position: item.position, partId: item.partId, writingTaskId: item.writingTaskId, speakingPartId: item.speakingPartId
        })))
      }
    }
    return test!.id
  })
  return getTest(copyId)
}

// ─── Sections ────────────────────────────────────────────────────────────────────────────

function checkSkill(skill: string): Skill {
  if (!isSkill(skill)) throw bad('Unknown section')
  return skill
}

async function upsertSection(testId: string, skill: Skill, values: Body = {}) {
  const db = useDb()
  const [existing] = await db.select().from(sections).where(and(eq(sections.testId, testId), eq(sections.skill, skill))).limit(1)
  if (existing) {
    if (Object.keys(values).length) await db.update(sections).set(values).where(eq(sections.id, existing.id))
    return existing.id
  }
  const [created] = await db.insert(sections).values({ testId, skill, position: SECTION_ORDER[skill], ...values }).returning({ id: sections.id })
  return created!.id
}

export async function saveSection(testId: string, skillName: string, body: Body) {
  const skill = checkSkill(skillName)
  const test = await loadTest({ id: testId })
  const prev = test.sections.find((s: any) => s.skill === 'LISTENING')
  const prevAudio = prev?.audioRef
  await upsertSection(testId, skill, {
    title: body.title ?? null, instructions: body.instructions ?? null, durationSeconds: body.durationSeconds ?? null,
    audioRef: skill === 'LISTENING' ? body.audioRef ?? null : null, settings: body.settings ?? {}
  })
  if (skill === 'LISTENING') {
    invalidateAudioHealth(prevAudio)
    invalidateAudioHealth(body.audioRef)
    // Another recording: its transcript and the parts' places in it no longer hold.
    if (prev && (prevAudio ?? null) !== (body.audioRef ?? null) && (prev.transcriptRef || prev.items?.some((i: any) => i.cutStatus))) await resetRecording(prev.id)
  }
  return getTest(testId)
}

export async function removeSection(testId: string, skillName: string) {
  const skill = checkSkill(skillName)
  await loadTest({ id: testId })
  const db = useDb()
  const [section] = await db.select().from(sections).where(and(eq(sections.testId, testId), eq(sections.skill, skill))).limit(1)
  if (section) {
    const [used] = await db.select({ n: count() }).from(attempts).where(eq(attempts.sectionId, section.id))
    if (used?.n) throw conflict('Candidates sat this section: it cannot be removed')
    await db.delete(sections).where(eq(sections.id, section.id))
  }
  return getTest(testId)
}

/** Places a library item in a section, creating the section when it is the first. */
export async function addItem(testId: string, skillName: string, body: Body, opts: { teacherId?: string | null } = {}) {
  const skill = checkSkill(skillName)
  const given = [body.partId, body.writingTaskId, body.speakingPartId].filter(Boolean)
  if (given.length !== 1) throw bad('Choose one part, writing task or speaking part')
  const test = await loadTest({ id: testId })
  const exam = examOfTest(test)
  let itemExam: string = exam
  if (body.partId) {
    const part = await partRow(body.partId)
    if (opts.teacherId && part.teacherId !== opts.teacherId) throw createError({ statusCode: 403, message: 'You can only attach your own parts' })
    if (part.skill !== skill) throw bad(`This is not a ${skill.toLowerCase()} part`)
    itemExam = part.exam
  }
  if (body.writingTaskId) {
    if (skill !== 'WRITING') throw bad('A writing task goes in the Writing section')
    const task = await writingTaskRow(body.writingTaskId)
    if (opts.teacherId && task.teacherId !== opts.teacherId) throw createError({ statusCode: 403, message: 'You can only attach your own writing tasks' })
    itemExam = task.exam
  }
  if (body.speakingPartId) {
    if (skill !== 'SPEAKING') throw bad('A speaking part goes in the Speaking section')
    const sp = await getSpeakingPart(body.speakingPartId)
    if (opts.teacherId && sp.teacherId !== opts.teacherId) throw createError({ statusCode: 403, message: 'You can only attach your own speaking parts' })
    itemExam = sp.exam
  }
  if (itemExam !== exam) throw bad(`This is written for ${itemExam === 'IELTS' ? 'IELTS' : 'Multilevel'}; the test is ${exam === 'IELTS' ? 'IELTS' : 'Multilevel'}`)
  const sectionId = await upsertSection(testId, skill)
  const db = useDb()
  const [duplicate] = await db.select({ id: sectionItems.id }).from(sectionItems).where(and(
    eq(sectionItems.sectionId, sectionId),
    body.partId ? eq(sectionItems.partId, body.partId) : body.writingTaskId ? eq(sectionItems.writingTaskId, body.writingTaskId) : eq(sectionItems.speakingPartId, body.speakingPartId)
  )).limit(1)
  if (duplicate) throw conflict('It is in this section already')
  const [last] = await db.select({ n: max(sectionItems.position) }).from(sectionItems).where(eq(sectionItems.sectionId, sectionId))
  await db.insert(sectionItems).values({
    sectionId, position: (last?.n ?? 0) + 1,
    partId: body.partId ?? null, writingTaskId: body.writingTaskId ?? null, speakingPartId: body.speakingPartId ?? null
  })
  return getTest(testId)
}

export async function removeItem(testId: string, itemId: string) {
  const db = useDb()
  const [item] = await db.select({ id: sectionItems.id }).from(sectionItems)
    .innerJoin(sections, eq(sections.id, sectionItems.sectionId))
    .where(and(eq(sectionItems.id, itemId), eq(sections.testId, testId))).limit(1)
  if (!item) throw notFound('Not found')
  await db.delete(sectionItems).where(eq(sectionItems.id, itemId))
  return getTest(testId)
}

export async function reorderItems(testId: string, skillName: string, ids: string[]) {
  const skill = checkSkill(skillName)
  const db = useDb()
  const [section] = await db.select().from(sections).where(and(eq(sections.testId, testId), eq(sections.skill, skill))).limit(1)
  if (!section) throw notFound('Section not found')
  const own = new Set((await db.select({ id: sectionItems.id }).from(sectionItems).where(eq(sectionItems.sectionId, section.id))).map(r => r.id))
  if (!Array.isArray(ids) || ids.length !== own.size || ids.some(id => !own.has(id))) throw bad('The list is incomplete')
  await db.transaction(async (tx) => {
    for (const [index, id] of ids.entries()) await tx.update(sectionItems).set({ position: index + 1 }).where(eq(sectionItems.id, id))
  })
  return getTest(testId)
}

/**
 * The published public tests of an exam in the catalogue's order, for arranging it (admins): each
 * with whether it was placed by hand yet.
 */
export async function catalogueOrder(exam: unknown) {
  const rows = await useDb().select({ id: tests.id, slug: tests.slug, title: tests.title, access: tests.access, category: tests.category, module: tests.module, pinnedAt: tests.pinnedAt, sortOrder: tests.sortOrder })
    .from(tests)
    .where(and(eq(tests.status, 'PUBLISHED'), eq(tests.visibility, 'PUBLIC'), testExamFilter(exam)))
    .orderBy(ARRANGED, PINNED_FIRST, ...BY_NUMBER)
  return rows.map(({ pinnedAt, sortOrder, ...r }) => ({ ...r, pinned: !!pinnedAt, arranged: sortOrder != null }))
}

/** Puts the given tests in this order in the catalogue (1 first). Tests not named keep their place. */
export async function setCatalogueOrder(ids: string[]) {
  if (!ids.length) return 0
  const values = sql.join(ids.map((id, i) => sql`(${id}::uuid, ${i + 1}::int)`), sql`, `)
  await useDb().execute(sql`update ${tests} set sort_order = v.n from (values ${values}) as v(id, n) where ${tests.id} = v.id`)
  return ids.length
}
