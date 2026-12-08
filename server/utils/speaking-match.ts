import { and, desc, eq, gte, inArray, isNotNull, lt, ne, or, sql } from 'drizzle-orm'
import { speakingMatches, speakingQueue, speakingRooms, users } from '../database/schema'
import { MATCH_ACCEPT_SECONDS, QUEUE_ALIVE_SECONDS, levelIndex, type QueueEntry, bestPartner, pairTopic, arenaName } from '../../shared/utils/speaking-arena'

/**
 * Quick Match: a student says what they would like to talk about and for how long, waits, and is
 * offered a partner of a similar level; when both accept within the time, a private room for two
 * opens. The queue is a table (so two server workers never pair one student twice): pairing locks the
 * rows it takes and skips rows another request is pairing. Nothing runs in the background: each
 * student's page asks for news every couple of seconds, and that request moves things on.
 */

const fail = (statusCode: number, message: string, data?: Record<string, unknown>) => createError({ statusCode, message, data })

export interface QueueSettings {
  topic: string
  durationMinutes: number
  similarLevel: boolean
}

export async function joinQueue(userId: string, s: QueueSettings) {
  const me = await requireSpeaker(userId)
  await leaveAllRooms(userId)
  const db = useDb()
  const now = new Date()
  const [existing] = await db.select().from(speakingQueue).where(eq(speakingQueue.userId, userId))
  if (existing?.status === 'PROPOSED') return queueStatus(userId)
  await db.insert(speakingQueue).values({ userId, level: me.level, topic: s.topic, durationMinutes: s.durationMinutes, similarLevel: s.similarLevel, status: 'WAITING', joinedAt: now, seenAt: now })
    .onConflictDoUpdate({ target: speakingQueue.userId, set: { level: me.level, topic: s.topic, durationMinutes: s.durationMinutes, similarLevel: s.similarLevel, status: 'WAITING', matchId: null, joinedAt: now, seenAt: now } })
  await tryPair(userId)
  return queueStatus(userId)
}

/** Looks for a partner for a waiting student, and proposes the pair. */
export async function tryPair(userId: string) {
  const db = useDb()
  const [recentRows, blocked] = await Promise.all([
    db.select({ a: speakingMatches.userA, b: speakingMatches.userB }).from(speakingMatches)
      .where(and(or(eq(speakingMatches.userA, userId), eq(speakingMatches.userB, userId)), eq(speakingMatches.status, 'ACCEPTED'), gte(speakingMatches.createdAt, new Date(Date.now() - 86_400_000)))),
    blockedBetween(userId)
  ])
  const recent = new Set(recentRows.map(r => (r.a === userId ? r.b : r.a)))
  return db.transaction(async (tx) => {
    const [mine] = await tx.select().from(speakingQueue).where(eq(speakingQueue.userId, userId)).for('update', { skipLocked: true })
    if (!mine || mine.status !== 'WAITING') return null
    const now = Date.now()
    const others = await tx.select().from(speakingQueue)
      .where(and(eq(speakingQueue.status, 'WAITING'), ne(speakingQueue.userId, userId), gte(speakingQueue.seenAt, new Date(now - QUEUE_ALIVE_SECONDS * 1000))))
      .orderBy(speakingQueue.joinedAt).limit(50).for('update', { skipLocked: true })
    const entry = (q: typeof mine): QueueEntry => ({ userId: q.userId, level: q.level, topic: q.topic, similarLevel: q.similarLevel, waited: Math.round((now - q.joinedAt.getTime()) / 1000) })
    const best = bestPartner(entry(mine), others.map(entry), recent, blocked)
    if (!best) return null
    const other = others.find(o => o.userId === best.userId)!
    const level = levelIndex(mine.level) <= levelIndex(other.level) ? mine.level : other.level
    const [match] = await tx.insert(speakingMatches).values({
      userA: other.userId, userB: userId, status: 'PROPOSED', topic: pairTopic(mine.topic, other.topic), level,
      durationMinutes: Math.min(mine.durationMinutes, other.durationMinutes), expiresAt: new Date(now + MATCH_ACCEPT_SECONDS * 1000)
    }).returning()
    await tx.update(speakingQueue).set({ status: 'PROPOSED', matchId: match!.id }).where(inArray(speakingQueue.userId, [userId, other.userId]))
    return match!
  })
}

/**
 * Proposals nobody answered in time: whoever accepted waits again (at the front), whoever did not
 * answer is taken out of the queue (they have probably gone).
 */
export async function expireMatches() {
  const db = useDb()
  return db.transaction(async (tx) => {
    const due = await tx.select().from(speakingMatches)
      .where(and(eq(speakingMatches.status, 'PROPOSED'), lt(speakingMatches.expiresAt, new Date()))).limit(50).for('update', { skipLocked: true })
    for (const m of due) {
      await tx.update(speakingMatches).set({ status: 'EXPIRED' }).where(eq(speakingMatches.id, m.id))
      for (const [id, ok] of [[m.userA, m.acceptedA], [m.userB, m.acceptedB]] as const) {
        if (ok) await tx.update(speakingQueue).set({ status: 'WAITING', matchId: null }).where(and(eq(speakingQueue.userId, id), eq(speakingQueue.matchId, m.id)))
        else await tx.delete(speakingQueue).where(and(eq(speakingQueue.userId, id), eq(speakingQueue.matchId, m.id)))
      }
    }
    // Students whose page stopped asking: gone.
    await tx.delete(speakingQueue).where(and(eq(speakingQueue.status, 'WAITING'), lt(speakingQueue.seenAt, new Date(Date.now() - 3 * QUEUE_ALIVE_SECONDS * 1000))))
    return due.length
  })
}

/** Where the student stands in Quick Match. */
export async function queueStatus(userId: string) {
  const db = useDb()
  const [q] = await db.select().from(speakingQueue).where(eq(speakingQueue.userId, userId))
  if (!q) {
    // Just matched: the room both are in.
    const [m] = await db.select({ roomId: speakingMatches.roomId }).from(speakingMatches)
      .innerJoin(speakingRooms, eq(speakingRooms.id, speakingMatches.roomId))
      .where(and(or(eq(speakingMatches.userA, userId), eq(speakingMatches.userB, userId)), eq(speakingMatches.status, 'ACCEPTED'), isNotNull(speakingMatches.roomId),
        gte(speakingMatches.createdAt, new Date(Date.now() - 5 * 60_000)), eq(speakingRooms.status, 'ACTIVE')))
      .orderBy(desc(speakingMatches.createdAt)).limit(1)
    return m?.roomId ? { state: 'MATCHED' as const, roomId: m.roomId } : { state: 'IDLE' as const }
  }
  if (q.status === 'WAITING') {
    const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(speakingQueue)
      .where(gte(speakingQueue.seenAt, new Date(Date.now() - QUEUE_ALIVE_SECONDS * 1000)))
    return { state: 'SEARCHING' as const, since: q.joinedAt.toISOString(), topic: q.topic, durationMinutes: q.durationMinutes, similarLevel: q.similarLevel, waiting: n }
  }
  const [m] = q.matchId ? await db.select().from(speakingMatches).where(eq(speakingMatches.id, q.matchId)) : []
  if (!m) return { state: 'IDLE' as const }
  const partnerId = m.userA === userId ? m.userB : m.userA
  const [p] = await db.select({ name: users.name, level: users.currentLevel }).from(users).where(eq(users.id, partnerId))
  return {
    state: 'PROPOSED' as const,
    matchId: m.id,
    expiresAt: m.expiresAt.toISOString(),
    now: new Date().toISOString(),
    topic: m.topic,
    durationMinutes: m.durationMinutes,
    level: m.level,
    partner: { name: arenaName(p?.name), level: arenaLevel(p?.level) },
    accepted: m.userA === userId ? m.acceptedA : m.acceptedB
  }
}

/** The searching page's regular check: still here, anything new? */
export async function pollQueue(userId: string) {
  const db = useDb()
  await db.update(speakingQueue).set({ seenAt: new Date() }).where(eq(speakingQueue.userId, userId))
  await expireMatches()
  const [q] = await db.select({ status: speakingQueue.status }).from(speakingQueue).where(eq(speakingQueue.userId, userId))
  if (q?.status === 'WAITING') await tryPair(userId)
  return queueStatus(userId)
}

export async function acceptMatch(userId: string, matchId: string) {
  const db = useDb()
  let roomId: string | null = null
  await db.transaction(async (tx) => {
    const [m] = await tx.select().from(speakingMatches).where(eq(speakingMatches.id, matchId)).for('update')
    if (!m || (m.userA !== userId && m.userB !== userId)) throw fail(404, 'Match not found')
    if (m.status === 'ACCEPTED') {
      roomId = m.roomId
      return
    }
    if (m.status !== 'PROPOSED' || m.expiresAt < new Date()) throw fail(410, 'This match has expired', { code: 'EXPIRED' })
    const acceptedA = m.acceptedA || m.userA === userId
    const acceptedB = m.acceptedB || m.userB === userId
    if (!(acceptedA && acceptedB)) {
      await tx.update(speakingMatches).set({ acceptedA, acceptedB }).where(eq(speakingMatches.id, m.id))
      return
    }
    const room = await createMatchRoom(tx, m.userA, m.userB, m.level, m.topic, m.durationMinutes)
    await tx.update(speakingMatches).set({ acceptedA, acceptedB, status: 'ACCEPTED', roomId: room.id }).where(eq(speakingMatches.id, m.id))
    await tx.delete(speakingQueue).where(inArray(speakingQueue.userId, [m.userA, m.userB]))
    roomId = room.id
  })
  if (roomId) {
    const [room] = await db.select().from(speakingRooms).where(eq(speakingRooms.id, roomId))
    if (room) scheduleRoom(room)
    lobbyChanged()
  }
  return queueStatus(userId)
}

/** Says no to a proposed partner (or stops searching): the other student goes back to waiting. */
export async function leaveQueue(userId: string, matchId?: string | null) {
  const db = useDb()
  await db.transaction(async (tx) => {
    const [q] = await tx.select().from(speakingQueue).where(eq(speakingQueue.userId, userId)).for('update')
    const id = matchId ?? q?.matchId
    if (id) {
      const [m] = await tx.select().from(speakingMatches).where(eq(speakingMatches.id, id)).for('update')
      if (m && m.status === 'PROPOSED' && (m.userA === userId || m.userB === userId)) {
        await tx.update(speakingMatches).set({ status: 'DECLINED' }).where(eq(speakingMatches.id, m.id))
        const other = m.userA === userId ? m.userB : m.userA
        await tx.update(speakingQueue).set({ status: 'WAITING', matchId: null }).where(and(eq(speakingQueue.userId, other), eq(speakingQueue.matchId, m.id)))
      }
    }
    await tx.delete(speakingQueue).where(eq(speakingQueue.userId, userId))
  })
  return { state: 'IDLE' as const }
}
