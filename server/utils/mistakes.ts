import { and, eq, inArray, sql } from 'drizzle-orm'
import { explanationOpens, mistakeNotes, questionItems } from '../database/schema'
import { type MistakeItemRow, groupMistakes, itemStatus } from '../../shared/utils/mistakes'
import { SECTION_WITH, paperSection, pickPart } from './content'
import { isAnswerCorrect, kindOf, markAsSet } from './answers'

/**
 * The mistakes notebook (shared/utils/mistakes.ts): the wrong answers a student gave in Listening
 * and Reading, and the questions they saved, to retry until they get them right. Results a mock
 * session still holds back are left out, as their review is.
 */

const NOT_HELD = sql`not exists (
  select 1 from mock_candidates c join mock_sessions s on s.id = c.session_id
  where c.id = t.mock_candidate_id and s.hold_results and c.released_at is null)`

export const isGroupId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)

/** The notebook's questions, one row each; `groupId`: only that task's. */
export async function notebookRows(userId: string, groupId?: string): Promise<MistakeItemRow[]> {
  const inGroup = groupId ? sql`and ans.item_id in (select id from question_items where group_id = ${groupId})` : sql``
  const savedInGroup = groupId ? sql`and item_id in (select id from question_items where group_id = ${groupId})` : sql``
  const rows = await useDb().execute(sql`
    with wrong as (
      select ans.item_id,
        count(*)::int as wrong_count,
        max(t.submitted_at) as last_wrong_at,
        (array_agg(ans.response order by t.submitted_at desc))[1] as last_answer,
        (array_agg(t.id order by t.submitted_at desc))[1] as attempt_id
      from answers ans join attempts t on t.id = ans.attempt_id
      where t.user_id = ${userId} and ans.is_correct = false and t.skill in ('LISTENING', 'READING') and ${NOT_HELD} ${inGroup}
      group by ans.item_id
    ),
    notes as (select * from mistake_notes where user_id = ${userId}),
    cand as (select item_id from wrong union select item_id from notes where saved ${savedInGroup})
    select qi.id as "itemId", qi.number, g.id as "groupId", g.type as "groupType", g.instruction,
      p.skill, p.part_number as "partNumber", p.title as "partTitle", p.exam,
      coalesce(w.attempt_id, n.attempt_id) as "attemptId", ts.title as "testTitle", ts.slug as "testSlug",
      coalesce(w.wrong_count, 0)::int as "wrongCount", w.last_wrong_at as "lastWrongAt", w.last_answer as "lastAnswer",
      coalesce(n.saved, false) as saved, n.saved_at as "savedAt", n.mastered_at as "masteredAt",
      coalesce(n.retries, 0)::int as retries, n.last_retry_at as "lastRetryAt"
    from cand
    join question_items qi on qi.id = cand.item_id
    join question_groups g on g.id = qi.group_id
    join parts p on p.id = g.part_id
    left join wrong w on w.item_id = qi.id
    left join notes n on n.item_id = qi.id
    left join attempts sa on sa.id = coalesce(w.attempt_id, n.attempt_id)
    left join tests ts on ts.id = sa.test_id
    order by coalesce(w.last_wrong_at, n.saved_at) desc nulls last
    limit 3000`)
  return [...rows] as unknown as MistakeItemRow[]
}

export async function notebookOf(userId: string) {
  return groupMistakes(await notebookRows(userId)).slice(0, 400)
}

/**
 * The newest result of this user's that had this task in it: the notebook shows only tasks the
 * student has sat (and so seen the review of). Null when there is none.
 */
export async function sourceAttempt(userId: string, groupId: string) {
  const [row] = await useDb().execute(sql`
    select t.id, t.section_id as "sectionId", p.part_number as "partNumber"
    from attempts t
    join section_items si on si.section_id = t.section_id
    join question_groups g on g.part_id = si.part_id
    join parts p on p.id = g.part_id
    where g.id = ${groupId} and t.user_id = ${userId} and t.skill in ('LISTENING', 'READING')
      and (t.part_number is null or t.part_number = p.part_number) and ${NOT_HELD}
    order by t.submitted_at desc limit 1`) as unknown as { id: string, sectionId: string, partNumber: number }[]
  return row ?? null
}

/** The task as it was sat, and its part's passage or recording; with keys only when asked. */
export async function loadTask(userId: string, groupId: string, withKeys: boolean) {
  const source = await sourceAttempt(userId, groupId)
  if (!source) throw createError({ statusCode: 404, message: 'Question not found' })
  const db = useDb()
  const whole = await db.query.sections.findFirst({ where: (s, { eq: e }) => e(s.id, source.sectionId), with: SECTION_WITH as any }) as any
  const picked = whole ? pickPart(whole, source.partNumber) : null
  if (!picked) throw createError({ statusCode: 404, message: 'Question not found' })
  const paper = paperSection(picked, withKeys)
  const part = paper.parts[0]
  const group = part?.groups?.find((g: any) => g.id === groupId)
  if (!part || !group) throw createError({ statusCode: 404, message: 'Question not found' })
  const test = await db.query.tests.findFirst({ where: (t, { eq: e }) => e(t.id, whole.testId), columns: { title: true, slug: true } })
  return { source, paper, part, group, test: test ?? null }
}

/** One task of the notebook to retry: the questions without their keys, and how each stands. */
export async function notebookTask(userId: string, groupId: string) {
  const { paper, part, group, test } = await loadTask(userId, groupId, false)
  const rows = await notebookRows(userId, groupId)
  const byItem = new Map(rows.map(r => [r.itemId, r]))
  return {
    group,
    part: {
      id: part.id, skill: paper.skill, exam: paper.exam, partNumber: part.partNumber, title: part.title ?? null,
      passage: paper.skill === 'READING' ? part.passage ?? null : null,
      audioUrl: part.audioUrl ?? paper.audioUrl ?? null,
      audioRange: part.audioUrl ? null : part.audioRange ?? null
    },
    test,
    saved: rows.some(r => r.saved),
    items: (group.items ?? []).map((item: any) => {
      const row = byItem.get(item.id)
      return { itemId: item.id, number: item.number, status: row ? itemStatus(row) : null, lastAnswer: row?.lastAnswer ?? null }
    })
  }
}

/**
 * A retry marked: each question right or wrong, the keys, and the explanations when the result it
 * came from had them opened (explanations.ts). A right answer masters the question, a wrong one opens
 * it again. `reveal`: only show the keys, counting nothing.
 */
export async function checkTask(userId: string, groupId: string, given: Record<string, string>, opts: { reveal?: boolean } = {}) {
  const { source, paper, part, group } = await loadTask(userId, groupId, true)
  const items: any[] = group.items ?? []
  const answerOf = (id: string) => (typeof given[id] === 'string' ? given[id]!.slice(0, 200) : '')
  const results = kindOf(group.type) === 'MULTI'
    ? markAsSet(items.map(q => ({ key: q.acceptedAnswers, answer: answerOf(q.id) })))
    : items.map(q => isAnswerCorrect(group.type, q.acceptedAnswers, answerOf(q.id)) === true)

  const db = useDb()
  const [opened] = await db.select({ day: explanationOpens.openedOn }).from(explanationOpens)
    .where(and(eq(explanationOpens.userId, userId), eq(explanationOpens.attemptId, source.id))).limit(1)
  const why = <T extends Record<string, any>>(from: T) => {
    if (opened) return from
    const { explanation: _e, evidence: _ev, ...rest } = from
    return rest
  }

  if (!opts.reveal) {
    const rows = await notebookRows(userId, groupId)
    const known = new Set(rows.map(r => r.itemId))
    const now = new Date()
    const marks = items.map((q, i) => ({ itemId: q.id, right: !!results[i] })).filter(m => known.has(m.itemId))
    if (marks.length) {
      await db.insert(mistakeNotes).values(marks.map(m => ({
        userId, itemId: m.itemId, attemptId: source.id, retries: 1, lastRetryAt: now, lastRetryCorrect: m.right, masteredAt: m.right ? now : null
      }))).onConflictDoUpdate({
        target: [mistakeNotes.userId, mistakeNotes.itemId],
        set: {
          retries: sql`${mistakeNotes.retries} + 1`,
          lastRetryAt: now,
          lastRetryCorrect: sql`excluded.last_retry_correct`,
          masteredAt: sql`excluded.mastered_at`,
          updatedAt: now
        }
      })
    }
  }

  return {
    group: {
      ...why(group),
      items: items.map((q, i) => ({ ...why(q), answer: opts.reveal ? null : answerOf(q.id) || null, isCorrect: opts.reveal ? false : !!results[i] }))
    },
    correct: opts.reveal ? null : results.filter(Boolean).length,
    total: items.length,
    explanations: !!opened,
    attemptId: source.id,
    transcriptUrl: paper.skill === 'LISTENING' ? (part.transcriptUrl ?? paper.transcriptUrl ?? null) : null
  }
}

/** Saves a task to the notebook (every question of it), or takes it out of Saved. */
export async function saveTask(userId: string, groupId: string, saved: boolean) {
  const { source, group } = await loadTask(userId, groupId, false)
  const ids: string[] = (group.items ?? []).map((q: any) => q.id)
  if (!ids.length) return { saved }
  const now = new Date()
  const db = useDb()
  if (saved) {
    await db.insert(mistakeNotes).values(ids.map(itemId => ({ userId, itemId, attemptId: source.id, saved: true, savedAt: now })))
      .onConflictDoUpdate({ target: [mistakeNotes.userId, mistakeNotes.itemId], set: { saved: true, savedAt: now, updatedAt: now } })
  } else {
    await db.update(mistakeNotes).set({ saved: false, savedAt: null, updatedAt: now })
      .where(and(eq(mistakeNotes.userId, userId), inArray(mistakeNotes.itemId, ids)))
  }
  return { saved }
}

/** "I've got it": the task's wrong answers marked mastered without a retry, or opened again. */
export async function masterTask(userId: string, groupId: string, mastered: boolean) {
  const rows = (await notebookRows(userId, groupId)).filter(r => r.wrongCount > 0)
  if (!rows.length) throw createError({ statusCode: 404, message: 'Question not found' })
  const now = new Date()
  await useDb().insert(mistakeNotes).values(rows.map(r => ({ userId, itemId: r.itemId, attemptId: r.attemptId, masteredAt: mastered ? now : null })))
    .onConflictDoUpdate({ target: [mistakeNotes.userId, mistakeNotes.itemId], set: { masteredAt: mastered ? now : null, updatedAt: now } })
  return { mastered }
}

/** Which of these tasks the user saved (for the result review's bookmarks). */
export async function savedGroupsOf(userId: string, groupIds: string[]) {
  if (!groupIds.length) return []
  const rows = await useDb().selectDistinct({ groupId: questionItems.groupId }).from(mistakeNotes)
    .innerJoin(questionItems, eq(questionItems.id, mistakeNotes.itemId))
    .where(and(eq(mistakeNotes.userId, userId), eq(mistakeNotes.saved, true), inArray(questionItems.groupId, groupIds)))
  return rows.map(r => r.groupId)
}
