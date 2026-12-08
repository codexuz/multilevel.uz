import { and, count, desc, eq, gte, inArray, sql } from 'drizzle-orm'
import { speakingDailyEntries, speakingDailyFeedback, users } from '../database/schema'
import { arenaName, SPEAKING_XP, DAILY_MIN_SECONDS, DAILY_MAX_SECONDS } from '../../shared/utils/speaking-arena'

/**
 * The Daily Topic: one question a day for everyone. A student records an answer (20 seconds to two
 * minutes); it stays private unless they share it, and shared answers get short notes from others.
 * An AI estimate is there for those who ask for it (a practice estimate, not an exam score).
 */

const fail = (statusCode: number, message: string, data?: Record<string, unknown>) => createError({ statusCode, message, data })

const topicCard = (t: Awaited<ReturnType<typeof dailyTopic>>) => t && { id: t.id, title: t.title, prompt: t.prompt, followUps: t.followUps, category: t.category, level: t.level }

/** For the lobby: today's topic, and whether the student answered it. */
export async function dailySummary(userId: string) {
  const day = tashkentDay()
  const db = useDb()
  const [topic, [mine], [shared]] = await Promise.all([
    dailyTopic(day),
    db.select({ id: speakingDailyEntries.id }).from(speakingDailyEntries).where(and(eq(speakingDailyEntries.userId, userId), eq(speakingDailyEntries.day, day))).limit(1),
    db.select({ n: count() }).from(speakingDailyEntries).where(and(eq(speakingDailyEntries.day, day), eq(speakingDailyEntries.shared, true), eq(speakingDailyEntries.hidden, false)))
  ])
  return { day, topic: topicCard(topic), answered: !!mine, shared: shared?.n ?? 0 }
}

export async function dailyState(userId: string) {
  const day = tashkentDay()
  const db = useDb()
  const blocked = await blockedBetween(userId)
  const [topic, [mine], entries, days, me] = await Promise.all([
    dailyTopic(day),
    db.select().from(speakingDailyEntries).where(and(eq(speakingDailyEntries.userId, userId), eq(speakingDailyEntries.day, day))).limit(1),
    db.select({
      id: speakingDailyEntries.id, userId: speakingDailyEntries.userId, audioRef: speakingDailyEntries.audioRef, durationSeconds: speakingDailyEntries.durationSeconds,
      createdAt: speakingDailyEntries.createdAt, name: users.name, level: users.currentLevel,
      notes: sql<number>`(select count(*)::int from speaking_daily_feedback f where f.entry_id = ${speakingDailyEntries.id})`
    }).from(speakingDailyEntries).innerJoin(users, eq(users.id, speakingDailyEntries.userId))
      .where(and(eq(speakingDailyEntries.day, day), eq(speakingDailyEntries.shared, true), eq(speakingDailyEntries.hidden, false)))
      .orderBy(desc(speakingDailyEntries.createdAt)).limit(60),
    db.select({ day: speakingDailyEntries.day }).from(speakingDailyEntries)
      .where(and(eq(speakingDailyEntries.userId, userId), gte(speakingDailyEntries.day, new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10))))
      .orderBy(desc(speakingDailyEntries.day)),
    arenaUser(userId)
  ])
  const others = entries.filter(e => e.userId !== userId && !blocked.has(e.userId))
  const ids = [...others.map(e => e.id), ...(mine ? [mine.id] : [])]
  const notes = ids.length
    ? await db.select().from(speakingDailyFeedback).where(inArray(speakingDailyFeedback.entryId, ids)).orderBy(speakingDailyFeedback.createdAt)
    : []
  const reviewers = notes.length
    ? new Map((await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, [...new Set(notes.map(n => n.reviewerId))]))).map(u => [u.id, arenaName(u.name)]))
    : new Map<string, string>()
  return {
    day,
    topic: topicCard(topic),
    aiAvailable: clipAiEnabled(),
    guidelines: !!me.guidelinesAt,
    streak: streakOf(days.map(d => d.day)),
    limits: { min: DAILY_MIN_SECONDS, max: DAILY_MAX_SECONDS },
    mine: mine
      ? {
          id: mine.id, audioUrl: mine.audioRef, durationSeconds: mine.durationSeconds, shared: mine.shared, hidden: mine.hidden,
          aiStatus: mine.aiStatus, ai: mine.ai,
          notes: notes.filter(n => n.entryId === mine.id && !blocked.has(n.reviewerId)).map(n => ({ id: n.id, from: reviewers.get(n.reviewerId) ?? 'Student', reviewerId: n.reviewerId, strength: n.strength, tip: n.tip }))
        }
      : null,
    entries: others.map(e => ({
      id: e.id, userId: e.userId, name: arenaName(e.name), level: arenaLevel(e.level), audioUrl: e.audioRef, durationSeconds: e.durationSeconds,
      notes: e.notes, myNote: notes.find(n => n.entryId === e.id && n.reviewerId === userId) ?? null
    }))
  }
}

export async function submitDaily(userId: string, input: { audioUrl: string, durationSeconds: number, shared: boolean, ai: boolean }) {
  await requireSpeaker(userId)
  const key = s3KeyFromUrl(input.audioUrl)
  if (!key?.startsWith(`recordings/${userId}/`)) throw fail(400, 'Not your recording')
  const seconds = Math.round(Number(input.durationSeconds) || 0)
  if (seconds < DAILY_MIN_SECONDS - 1) throw fail(400, `Please speak for at least ${DAILY_MIN_SECONDS} seconds`)
  const day = tashkentDay()
  const topic = await dailyTopic(day)
  const db = useDb()
  const wantAi = !!input.ai && clipAiEnabled()
  const values = {
    topicId: topic?.id ?? null, audioRef: input.audioUrl, durationSeconds: Math.min(seconds, DAILY_MAX_SECONDS + 5), shared: !!input.shared,
    ai: null, aiStatus: wantAi ? 'PENDING' : 'NONE', updatedAt: new Date()
  }
  const [entry] = await db.insert(speakingDailyEntries).values({ userId, day, ...values })
    .onConflictDoUpdate({ target: [speakingDailyEntries.userId, speakingDailyEntries.day], set: values }).returning()
  // A new recording: notes on the old one no longer fit it.
  await db.delete(speakingDailyFeedback).where(eq(speakingDailyFeedback.entryId, entry!.id))
  const xp = await awardXpQuietly(userId, 'speaking', SPEAKING_XP.daily, `speaking:daily:${day}`)
  if (wantAi && topic) {
    assessSingleSpeakingClip({ audioRef: input.audioUrl, questionTitle: topic.title, questionPrompt: topic.prompt, durationSeconds: seconds, userId })
      .then(ai => db.update(speakingDailyEntries).set({ ai, aiStatus: 'DONE' }).where(and(eq(speakingDailyEntries.id, entry!.id), eq(speakingDailyEntries.audioRef, input.audioUrl))))
      .catch(async (e) => {
        console.error('[speaking] daily AI estimate failed:', e?.message || e)
        await db.update(speakingDailyEntries).set({ aiStatus: 'FAILED' }).where(and(eq(speakingDailyEntries.id, entry!.id), eq(speakingDailyEntries.audioRef, input.audioUrl)))
      })
  }
  return { id: entry!.id, xp }
}

async function myEntry(userId: string, entryId: string) {
  const [e] = await useDb().select().from(speakingDailyEntries).where(and(eq(speakingDailyEntries.id, entryId), eq(speakingDailyEntries.userId, userId)))
  if (!e) throw fail(404, 'Answer not found')
  return e
}

export async function shareDaily(userId: string, entryId: string, shared: boolean) {
  await myEntry(userId, entryId)
  if (shared) await requireSpeaker(userId)
  await useDb().update(speakingDailyEntries).set({ shared, updatedAt: new Date() }).where(eq(speakingDailyEntries.id, entryId))
}

export async function deleteDaily(userId: string, entryId: string) {
  const e = await myEntry(userId, entryId)
  await useDb().delete(speakingDailyEntries).where(eq(speakingDailyEntries.id, e.id))
  const key = s3KeyFromUrl(e.audioRef)
  if (key?.startsWith(`recordings/${userId}/`)) deleteS3Objects([key]).catch(() => {})
}

export async function noteDaily(userId: string, entryId: string, input: { strength: string, tip?: string }) {
  await requireSpeaker(userId)
  const db = useDb()
  const [e] = await db.select().from(speakingDailyEntries).where(and(eq(speakingDailyEntries.id, entryId), eq(speakingDailyEntries.shared, true), eq(speakingDailyEntries.hidden, false)))
  if (!e) throw fail(404, 'Answer not found')
  if (e.userId === userId) throw fail(400, 'Not your own answer')
  if ((await blockedBetween(userId)).has(e.userId)) throw fail(403, 'You cannot write to this student')
  const strength = await cleanNote(input.strength)
  if (!strength) throw fail(400, 'Say one thing they did well')
  const tip = await cleanNote(input.tip)
  await db.insert(speakingDailyFeedback).values({ entryId, reviewerId: userId, strength, tip })
    .onConflictDoUpdate({ target: [speakingDailyFeedback.entryId, speakingDailyFeedback.reviewerId], set: { strength, tip } })
  return { xp: await feedbackXp(userId, `speaking:fb:daily:${entryId}`) }
}
