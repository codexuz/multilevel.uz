import { and, desc, eq, inArray, or, sql } from 'drizzle-orm'
import {
  assignmentPieces, assignments, classGroups, classMembers, dictations, grammarGames, grammarPlays, grammarQuestions,
  grammarTopics, vocabCards, vocabDecks
} from '../database/schema'
import { dictationItemCount, dictationReady, normalizeDictationMode } from '../../shared/utils/dictation'
import { CONTENT_KINDS, MIN_DECK_CARDS, MIN_GRAMMAR_QUESTIONS, type ContentKind } from '../../shared/utils/authoring'

/**
 * Who may see a deck or a grammar topic, and setting either to groups as homework
 * (shared/utils/authoring.ts). The same rules for both:
 *
 * - its author and admins always;
 * - every signed-in user when it is PUBLIC;
 * - the students (and teacher) of a group it is set to as homework, whatever its visibility now.
 *
 * Guests see nothing.
 */

type Viewer = { id: string, role: string } | null
const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)

export const isContentKind = (v: unknown): v is ContentKind => CONTENT_KINDS.includes(v as ContentKind)

/** The assignment pieces' column that holds this kind. */
const pieceColumn = (kind: ContentKind) =>
  kind === 'DECK' ? assignmentPieces.deckId : kind === 'DICTATION' ? assignmentPieces.dictationId : assignmentPieces.grammarTopicId

/** Whether it is set as homework to a group this user is in or teaches. */
export async function setToMyGroup(userId: string, kind: ContentKind, id: string) {
  const column = pieceColumn(kind)
  const [hit] = await useDb().select({ one: sql<number>`1` }).from(assignmentPieces)
    .innerJoin(assignments, eq(assignments.id, assignmentPieces.assignmentId))
    .innerJoin(classGroups, eq(classGroups.id, assignments.groupId))
    .leftJoin(classMembers, and(eq(classMembers.groupId, assignments.groupId), eq(classMembers.userId, userId)))
    .where(and(eq(column, id), or(eq(classGroups.teacherId, userId), eq(classMembers.userId, userId))))
    .limit(1)
  return !!hit
}

/** Whether a viewer may open (study, play, preview) one of them. */
export async function mayViewContent(viewer: Viewer, kind: ContentKind, row: { id: string, ownerId: string | null, visibility: string }) {
  if (!viewer) return false
  if (viewer.role === 'admin' || (row.ownerId && row.ownerId === viewer.id)) return true
  if (row.visibility === 'PUBLIC') return true
  return setToMyGroup(viewer.id, kind, row.id)
}

/** Whether a teacher may set it to their groups: their own, or anyone's public one. */
export const maySetContent = (user: { id: string, role: string }, row: { ownerId: string | null, visibility: string }) =>
  user.role === 'admin' || row.ownerId === user.id || row.visibility === 'PUBLIC'

/** A deck, topic or dictation as a piece of homework: checked that the teacher may set it and that it is ready. */
export async function contentPiece(user: { id: string, role: string }, kind: ContentKind, id: unknown) {
  const db = useDb()
  if (!isUuid(id)) throw createError({ statusCode: 400, message: kind === 'DECK' ? 'Pick a deck' : kind === 'DICTATION' ? 'Pick a dictation' : 'Pick a grammar topic' })
  if (kind === 'DICTATION') {
    const [d] = await db.select({
      id: dictations.id, title: dictations.title, ownerId: dictations.authorId, visibility: dictations.visibility, mode: dictations.mode, segments: dictations.segments
    }).from(dictations).where(eq(dictations.id, id)).limit(1)
    if (!d || !maySetContent(user, d)) throw createError({ statusCode: 400, message: 'Pick one of your dictations, or a public one' })
    if (!dictationReady(normalizeDictationMode(d.mode), d.segments)) throw createError({ statusCode: 400, message: `"${d.title}" is not finished yet` })
    return { kind, deckId: null, grammarTopicId: null, dictationId: d.id, title: d.title, slug: null as string | null }
  }
  if (kind === 'DECK') {
    const [d] = await db.select({
      id: vocabDecks.id, title: vocabDecks.title, ownerId: vocabDecks.teacherId, visibility: vocabDecks.visibility,
      cards: sql<number>`(select count(*)::int from ${vocabCards} where "vocab_cards"."deck_id" = "vocab_decks"."id")`
    }).from(vocabDecks).where(eq(vocabDecks.id, id)).limit(1)
    if (!d || !maySetContent(user, d)) throw createError({ statusCode: 400, message: 'Pick one of your decks, or a public one' })
    if (d.cards < MIN_DECK_CARDS) throw createError({ statusCode: 400, message: `"${d.title}" needs at least ${MIN_DECK_CARDS} cards first` })
    return { kind, deckId: d.id, grammarTopicId: null, dictationId: null, title: d.title, slug: null as string | null }
  }
  const [g] = await db.select({
    id: grammarTopics.id, title: grammarTopics.title, slug: grammarTopics.slug, ownerId: grammarTopics.authorId, visibility: grammarTopics.visibility,
    questions: sql<number>`(select count(*)::int from ${grammarQuestions} q join ${grammarGames} g on g.id = q.game_id where g.topic_id = "grammar_topics"."id")`
  }).from(grammarTopics).where(eq(grammarTopics.id, id)).limit(1)
  if (!g || !maySetContent(user, g)) throw createError({ statusCode: 400, message: 'Pick one of your grammar topics, or a public one' })
  if (g.questions < MIN_GRAMMAR_QUESTIONS) throw createError({ statusCode: 400, message: `"${g.title}" needs at least ${MIN_GRAMMAR_QUESTIONS} questions first` })
  return { kind, deckId: null, grammarTopicId: g.id, dictationId: null, title: g.title, slug: g.slug as string | null }
}

/**
 * Sets one deck or topic to several of the teacher's groups at once: an assignment in each (one piece),
 * with the same due date and note; their students hear of it on Telegram.
 */
export async function assignContent(user: { id: string, role: string }, body: { kind?: unknown, id?: unknown, groupIds?: unknown, dueAt?: unknown, note?: unknown }) {
  if (!isContentKind(body.kind)) throw createError({ statusCode: 400, message: 'Pick a deck, a grammar topic or a dictation' })
  const piece = await contentPiece(user, body.kind, body.id)
  const ids = Array.isArray(body.groupIds) ? [...new Set(body.groupIds.filter(isUuid))].slice(0, 30) : []
  if (!ids.length) throw createError({ statusCode: 400, message: 'Pick at least one group' })
  const db = useDb()
  const groups = await db.select().from(classGroups).where(and(inArray(classGroups.id, ids), eq(classGroups.archived, false)))
  const mine = groups.filter(g => g.teacherId === user.id || user.role === 'admin')
  if (mine.length !== ids.length) throw createError({ statusCode: 400, message: 'Pick your own groups' })
  const dueAt = body.dueAt ? new Date(String(body.dueAt)) : null
  if (dueAt && Number.isNaN(dueAt.getTime())) throw createError({ statusCode: 400, message: 'Pick a due date' })
  const note = String(body.note ?? '').trim().slice(0, 500) || null
  const made = []
  for (const g of mine) made.push(await createGroupWork(user, g, [{ ...piece, testId: null, skill: null, partNumber: null, taskId: null, exerciseId: null }], dueAt, note))
  return { assignments: made.length }
}

/** Where a deck or topic is set as homework in this teacher's groups, newest first, with how many have done it. */
export async function contentHomework(user: { id: string, role: string }, kind: ContentKind, id: string) {
  if (!isUuid(id)) return []
  const db = useDb()
  const column = pieceColumn(kind)
  const rows = await db.select({ a: assignments, groupName: classGroups.name })
    .from(assignmentPieces)
    .innerJoin(assignments, eq(assignments.id, assignmentPieces.assignmentId))
    .innerJoin(classGroups, eq(classGroups.id, assignments.groupId))
    .where(and(eq(column, id), user.role === 'admin' ? sql`true` : eq(classGroups.teacherId, user.id)))
    .orderBy(desc(assignments.createdAt))
    .limit(60)
  if (!rows.length) return []
  const list = rows.map(r => r.a)
  const pieceMap = await piecesOf(list)
  const members = await db.select({ groupId: classMembers.groupId, userId: classMembers.userId }).from(classMembers)
    .where(inArray(classMembers.groupId, [...new Set(list.map(a => a.groupId))]))
  return Promise.all(rows.map(async ({ a, groupName }) => {
    const ids = members.filter(m => m.groupId === a.groupId).map(m => m.userId)
    const handIns = await assignmentHandIns(a, ids, pieceMap.get(a.id))
    const scores = [...handIns.values()].map(h => h.score).filter((s): s is number => s != null)
    return {
      id: a.id,
      group: { id: a.groupId, name: groupName },
      dueAt: a.dueAt,
      note: a.note,
      createdAt: a.createdAt,
      students: ids.length,
      done: handIns.size,
      // Out of 75, as every piece's score is: shown as a percent.
      averagePercent: scores.length ? Math.round(scores.reduce((x, y) => x + y, 0) / scores.length / 75 * 100) : null
    }
  }))
}

/** The ids of the decks and topics set to a group as homework (for its vocabulary page and counts). */
export async function groupContentIds(groupIds: string[]) {
  if (!groupIds.length) return [] as { groupId: string, deckId: string | null, grammarTopicId: string | null, setAt: Date }[]
  return useDb().selectDistinct({
    groupId: assignments.groupId, deckId: assignmentPieces.deckId, grammarTopicId: assignmentPieces.grammarTopicId, setAt: assignments.createdAt
  }).from(assignmentPieces)
    .innerJoin(assignments, eq(assignments.id, assignmentPieces.assignmentId))
    .where(and(inArray(assignments.groupId, groupIds), or(sql`${assignmentPieces.deckId} is not null`, sql`${assignmentPieces.grammarTopicId} is not null`)))
}

/** The decks set as homework to groups a student is in (each once). */
export async function studentDeckIds(userId: string) {
  const rows = await useDb().selectDistinct({ deckId: assignmentPieces.deckId }).from(assignmentPieces)
    .innerJoin(assignments, eq(assignments.id, assignmentPieces.assignmentId))
    .innerJoin(classMembers, and(eq(classMembers.groupId, assignments.groupId), eq(classMembers.userId, userId)))
    .innerJoin(classGroups, and(eq(classGroups.id, assignments.groupId), eq(classGroups.archived, false)))
    .where(sql`${assignmentPieces.deckId} is not null`)
  return rows.map(r => r.deckId!)
}

/** The groups each of these decks or topics is set to (for library cards). */
export async function contentGroups(kind: ContentKind, ids: string[], teacherId?: string) {
  if (!ids.length) return new Map<string, { id: string, name: string }[]>()
  const column = pieceColumn(kind)
  const rows = await useDb().selectDistinct({ itemId: column, id: classGroups.id, name: classGroups.name }).from(assignmentPieces)
    .innerJoin(assignments, eq(assignments.id, assignmentPieces.assignmentId))
    .innerJoin(classGroups, eq(classGroups.id, assignments.groupId))
    .where(and(inArray(column, ids), teacherId ? eq(classGroups.teacherId, teacherId) : sql`true`))
  const out = new Map<string, { id: string, name: string }[]>()
  for (const r of rows) out.set(r.itemId!, [...(out.get(r.itemId!) ?? []), { id: r.id, name: r.name }])
  return out
}

/** A teacher's decks, grammar topics and dictations in one list, newest change first: what the library shows. */
export async function teacherLibrary(user: { id: string, role: string }) {
  const db = useDb()
  const [decks, topics] = await Promise.all([
    db.select({
      id: vocabDecks.id, title: vocabDecks.title, description: vocabDecks.description, level: vocabDecks.level, category: vocabDecks.category,
      topic: vocabDecks.topic, visibility: vocabDecks.visibility, theme: vocabDecks.theme, coverUrl: vocabDecks.coverUrl,
      backgroundUrl: vocabDecks.backgroundUrl, plays: vocabDecks.playsCount, updatedAt: vocabDecks.updatedAt,
      items: sql<number>`(select count(*)::int from ${vocabCards} where "vocab_cards"."deck_id" = "vocab_decks"."id")`
    }).from(vocabDecks).where(eq(vocabDecks.teacherId, user.id)).orderBy(desc(vocabDecks.updatedAt)).limit(500),
    db.select({
      id: grammarTopics.id, slug: grammarTopics.slug, title: grammarTopics.title, description: grammarTopics.summary, level: grammarTopics.level,
      visibility: grammarTopics.visibility, status: grammarTopics.status, reviewNote: grammarTopics.reviewNote, theme: grammarTopics.theme,
      coverUrl: grammarTopics.coverUrl, backgroundUrl: grammarTopics.backgroundUrl, updatedAt: grammarTopics.updatedAt,
      items: sql<number>`(select count(*)::int from ${grammarQuestions} q join ${grammarGames} g on g.id = q.game_id where g.topic_id = "grammar_topics"."id")`,
      plays: sql<number>`(select count(*)::int from ${grammarPlays} where "grammar_plays"."topic_id" = "grammar_topics"."id")`
    }).from(grammarTopics).where(eq(grammarTopics.authorId, user.id)).orderBy(desc(grammarTopics.updatedAt)).limit(500)
  ])
  const [deckGroups, topicGroups] = await Promise.all([
    contentGroups('DECK', decks.map(d => d.id), user.id),
    contentGroups('GRAMMAR', topics.map(t => t.id), user.id)
  ])
  const dictationRows = await teacherDictations(user.id)
  const dictationGroups = await contentGroups('DICTATION', dictationRows.map(d => d.id), user.id)
  return [
    ...dictationRows.map(({ segments, mode, ...d }) => ({
      ...d, kind: 'DICTATION' as const, slug: null, topic: null, featured: false, islandStatus: null, reviewNote: null, groups: dictationGroups.get(d.id) ?? [],
      mode: normalizeDictationMode(mode), items: dictationItemCount(normalizeDictationMode(mode), segments)
    })),
    ...decks.map(d => ({ ...d, kind: 'DECK' as const, slug: null, category: d.category, featured: false, islandStatus: null, reviewNote: null, groups: deckGroups.get(d.id) ?? [] })),
    ...topics.map(t => ({ ...t, kind: 'GRAMMAR' as const, category: 'Grammar', topic: null, featured: t.status === 'PUBLISHED', islandStatus: t.status, groups: topicGroups.get(t.id) ?? [] }))
  ].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
}
