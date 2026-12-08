import { eq } from 'drizzle-orm'
import { assignmentPieces, assignments, classMembers, type classGroups } from '../database/schema'

/** A piece of work as it is set: what it is, and its name and test slug for the students' message. */
export interface NewPiece {
  kind: 'TEST' | 'TASK' | 'EXERCISE' | 'DECK' | 'GRAMMAR'
  testId: string | null
  skill: string | null
  partNumber: number | null
  taskId: string | null
  exerciseId: string | null
  deckId: string | null
  grammarTopicId: string | null
  title: string
  slug: string | null
}

/** Where a student starts a piece set alone: its test, its deck, its topic, or the work page. */
export function pieceStart(p: Pick<NewPiece, 'kind' | 'slug' | 'skill' | 'partNumber' | 'deckId'>, pieceId: string) {
  if (p.kind === 'TEST') return `/tests/${p.slug}/${p.skill!.toLowerCase()}${p.partNumber ? `?part=${p.partNumber}` : ''}`
  if (p.kind === 'DECK') return `/words/decks/${p.deckId}`
  if (p.kind === 'GRAMMAR') return `/grammar/${p.slug}`
  return `/work/${pieceId}`
}

/**
 * Sets work to a group: the assignment and its pieces in one go, then each student hears of it on
 * Telegram (one piece opens it; several open the group, where each has its own start).
 */
export async function createGroupWork(user: { id: string }, group: typeof classGroups.$inferSelect, pieces: NewPiece[], dueAt: Date | null, note: string | null) {
  const db = useDb()
  const first = pieces[0]!
  const firstTest = pieces.find(p => p.kind === 'TEST')
  const a = await db.transaction(async (tx) => {
    const [row] = await tx.insert(assignments).values({ groupId: group.id, testId: firstTest?.testId ?? null, skill: firstTest?.skill ?? null, partNumber: firstTest?.partNumber ?? null, dueAt, note, createdById: user.id }).returning()
    const made = await tx.insert(assignmentPieces).values(pieces.map((p, i) => ({
      assignmentId: row!.id, position: i + 1, kind: p.kind, testId: p.testId, skill: p.skill, partNumber: p.partNumber,
      taskId: p.taskId, exerciseId: p.exerciseId, deckId: p.deckId, grammarTopicId: p.grammarTopicId
    }))).returning({ id: assignmentPieces.id })
    return { ...row!, firstPieceId: made[0]!.id }
  })
  const members = await db.select({ userId: classMembers.userId }).from(classMembers).where(eq(classMembers.groupId, group.id))
  const path = pieces.length > 1 ? `/groups/${group.id}` : pieceStart(first, a.firstPieceId)
  const listed = pieces.map(p => ({ kind: p.kind, skill: p.skill, partNumber: p.partNumber, test: { title: p.title }, title: p.title }))
  // In the background: with email a large group takes a few seconds, and the teacher need not wait.
  void (async () => {
    for (const m of members) {
      await notifyUser(m.userId, l => ({ text: MSG.newWork(l, group.name, MSG.workList(l, listed), dueAt, note), path, button: MSG.start[l] })).catch(() => false)
    }
  })()
  return { ...a, pieces: pieces.length }
}
