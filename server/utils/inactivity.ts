import { and, eq, inArray, sql } from 'drizzle-orm'
import {
  attempts,
  courseAssignmentSubmissions,
  exerciseAttempts,
  lessonProgress,
  sessions,
  speakingResponses,
  users,
  xpEvents
} from '../database/schema'
import { telegramApi, telegramBotToken } from './telegram'
import { MSG, asLocale } from './messages'

export const INACTIVE_PURGE_DAYS = 30
export const INACTIVE_WARN_GRACE_DAYS = 7
export const INACTIVE_WARN_AFTER_DAYS = INACTIVE_PURGE_DAYS - INACTIVE_WARN_GRACE_DAYS

const DAY_MS = 24 * 60 * 60 * 1000

export type InactivityAction = 'keep' | 'warn' | 'purge'

export interface InactivityCandidate {
  role: string
  lastActiveAt: Date
  inactivityWarnedAt: Date | null
  hasTelegram: boolean
}

/**
 * Pure decision rule for inactive accounts:
 * - Never warns or purges teachers or admins (they own courses, classes, and tests).
 * - Students with Telegram receive a warning at >= 23 days inactive and a 7-day grace window
 *   before purging (>= 30 days inactive AND >= 7 days after warning).
 * - Students without Telegram are purged once inactive > 30 days.
 */
export function classifyInactiveUser(u: InactivityCandidate, now = new Date()): InactivityAction {
  if (u.role !== 'student') return 'keep'
  const inactiveMs = now.getTime() - u.lastActiveAt.getTime()
  const purgeThresholdMs = INACTIVE_PURGE_DAYS * DAY_MS
  const warnThresholdMs = INACTIVE_WARN_AFTER_DAYS * DAY_MS
  const graceMs = INACTIVE_WARN_GRACE_DAYS * DAY_MS

  if (u.hasTelegram) {
    if (!u.inactivityWarnedAt) {
      return inactiveMs >= warnThresholdMs ? 'warn' : 'keep'
    }
    const warnedForMs = now.getTime() - u.inactivityWarnedAt.getTime()
    return inactiveMs >= purgeThresholdMs && warnedForMs >= graceMs ? 'purge' : 'keep'
  }

  return inactiveMs >= purgeThresholdMs ? 'purge' : 'keep'
}

const siteUrl = () => String(useRuntimeConfig().public.siteUrl || 'https://mockmee.uz').replace(/\/$/, '')

async function sendDirectTelegram(telegramId: string, text: string, button: string): Promise<boolean> {
  if (!telegramBotToken()) return false
  const res = await telegramApi('sendMessage', {
    chat_id: telegramId,
    text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: [[{ text: button, url: siteUrl() }]] }
  }).catch((e: any) => ({ ok: false, description: e?.data?.description || e?.message }))
  if (!res.ok) console.warn('[inactivity] Telegram notice not sent:', res.description)
  return !!res.ok
}

/** Collects S3 object keys owned by a student before their DB rows cascade-delete. */
async function collectUserS3Keys(userId: string, avatarUrl: string | null): Promise<string[]> {
  const db = useDb()
  const keys: string[] = []

  if (avatarUrl) {
    const key = s3KeyFromUrl(avatarUrl)
    if (key?.startsWith(`avatars/${userId}/`)) keys.push(key)
  }

  const userAttempts = await db.select({ id: attempts.id }).from(attempts).where(eq(attempts.userId, userId))
  if (userAttempts.length) {
    const recs = await db.select({ audioRef: speakingResponses.audioRef })
      .from(speakingResponses)
      .where(inArray(speakingResponses.attemptId, userAttempts.map(a => a.id)))
    for (const r of recs) {
      const key = s3KeyFromUrl(r.audioRef)
      if (key?.startsWith(`recordings/${userId}/`)) keys.push(key)
    }
  }

  const subs = await db.select({ attachments: courseAssignmentSubmissions.attachments })
    .from(courseAssignmentSubmissions)
    .where(eq(courseAssignmentSubmissions.userId, userId))
  for (const s of subs) {
    for (const a of s.attachments ?? []) {
      const key = s3KeyFromUrl(a.url)
      if (key?.startsWith(`courses/submissions/${userId}/`)) keys.push(key)
    }
  }

  return keys
}

/**
 * Daily job:
 * 1. Finds student accounts inactive for >= 23 days based on GREATEST() across users + all activity tables.
 * 2. Sends a 7-day warning via Telegram before purging.
 * 3. For students inactive > 30 days (and warned >= 7 days ago when Telegram-linked), sends a final
 *    Telegram notice, deletes the user row (cascading attempts, sessions, progress, submissions, etc.),
 *    and deletes their uploaded S3 files.
 */
export async function purgeInactiveUsers(now = new Date()) {
  const db = useDb()
  const warnCutoff = new Date(now.getTime() - INACTIVE_WARN_AFTER_DAYS * DAY_MS)

  const rows = await db
    .select({
      id: users.id,
      role: users.role,
      telegramId: users.telegramId,
      locale: users.locale,
      avatarUrl: users.avatarUrl,
      inactivityWarnedAt: users.inactivityWarnedAt,
      effectiveLastActive: sql<Date>`GREATEST(
        COALESCE(${users.lastActiveAt}, to_timestamp(0)),
        ${users.updatedAt},
        ${users.createdAt},
        COALESCE((SELECT MAX(${sessions.lastSeenAt}) FROM ${sessions} WHERE ${sessions.userId} = ${users.id}), to_timestamp(0)),
        COALESCE((SELECT MAX(${attempts.submittedAt}) FROM ${attempts} WHERE ${attempts.userId} = ${users.id}), to_timestamp(0)),
        COALESCE((SELECT MAX(${exerciseAttempts.submittedAt}) FROM ${exerciseAttempts} WHERE ${exerciseAttempts.userId} = ${users.id}), to_timestamp(0)),
        COALESCE((SELECT MAX(${courseAssignmentSubmissions.submittedAt}) FROM ${courseAssignmentSubmissions} WHERE ${courseAssignmentSubmissions.userId} = ${users.id}), to_timestamp(0)),
        COALESCE((SELECT MAX(${xpEvents.createdAt}) FROM ${xpEvents} WHERE ${xpEvents.userId} = ${users.id}), to_timestamp(0)),
        COALESCE((SELECT MAX(${lessonProgress.completedAt}) FROM ${lessonProgress} WHERE ${lessonProgress.userId} = ${users.id}), to_timestamp(0))
      )`
    })
    .from(users)
    .where(and(
      eq(users.role, 'student'),
      sql`GREATEST(
        COALESCE(${users.lastActiveAt}, to_timestamp(0)),
        ${users.updatedAt},
        ${users.createdAt}
      ) <= ${warnCutoff}`
    ))

  let warned = 0
  let purged = 0
  let s3Deleted = 0

  for (const row of rows) {
    const lastActiveAt = row.effectiveLastActive instanceof Date
      ? row.effectiveLastActive
      : new Date(row.effectiveLastActive)
    if (Number.isNaN(lastActiveAt.getTime())) continue

    const action = classifyInactiveUser({
      role: row.role,
      lastActiveAt,
      inactivityWarnedAt: row.inactivityWarnedAt,
      hasTelegram: !!row.telegramId
    }, now)

    const locale = asLocale(row.locale)

    if (action === 'warn' && row.telegramId) {
      await sendDirectTelegram(
        row.telegramId,
        MSG.inactivityWarning(locale, INACTIVE_WARN_GRACE_DAYS),
        MSG.inactivityWarningButton[locale]
      )
      await db.update(users)
        .set({ inactivityWarnedAt: now })
        .where(eq(users.id, row.id))
      warned++
      continue
    }

    if (action === 'purge') {
      const s3Keys = await collectUserS3Keys(row.id, row.avatarUrl)

      // Notify via Telegram right before permanently removing the account and all associated data.
      if (row.telegramId) {
        await sendDirectTelegram(
          row.telegramId,
          MSG.inactivityPurged(locale),
          MSG.inactivityPurgedButton[locale]
        )
      }

      const [removed] = await db.delete(users)
        .where(and(eq(users.id, row.id), eq(users.role, 'student')))
        .returning({ id: users.id })

      if (removed) {
        purged++
        if (s3Keys.length) {
          s3Deleted += await deleteS3Objects(s3Keys)
        }
      }
    }
  }

  return { checked: rows.length, warned, purged, s3Deleted }
}
