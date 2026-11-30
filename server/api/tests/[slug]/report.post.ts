import { eq } from 'drizzle-orm'
import { supportFeedback, tests, users } from '../../../database/schema'
import { escapeTelegramHtml, notifyAdminsTelegram } from '../../../utils/notify'

const CATEGORIES: Record<string, string> = {
  wrong_answer: 'Wrong answer / key',
  audio: 'Audio problem',
  typo: 'Typo / missing text',
  image: 'Image / diagram issue',
  other: 'Other issue'
}

const WINDOW_MS = 60 * 60 * 1000
const MAX_PER_HOUR = 10
const buckets = new Map<string, number[]>()

function checkRateLimit(key: string) {
  const now = Date.now()
  const cutoff = now - WINDOW_MS
  const hits = (buckets.get(key) ?? []).filter(ts => ts > cutoff)
  if (hits.length >= MAX_PER_HOUR) {
    throw createError({ statusCode: 429, message: 'Too many error reports. Please try again later.' })
  }
  hits.push(now)
  buckets.set(key, hits)
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) {
      if (!v.length || v[v.length - 1]! <= cutoff) buckets.delete(k)
    }
  }
}

/**
 * Students report an error inside an exam paper (wrong key, broken audio/image, typo).
 * Saves a persistent bug record in `support_feedback` and immediately notifies admins via the Telegram bot.
 */
export default defineEventHandler(async (event) => {
  const user = await optionalUser(event)
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  checkRateLimit(user ? `u:${user.id}` : `ip:${ip}`)

  const slug = getRouterParam(event, 'slug')
  if (!slug) throw createError({ statusCode: 400, message: 'Missing test slug' })

  const body = await readBody<{
    skill?: string
    partLabel?: string | null
    questionNumber?: string | number | null
    category?: string
    message?: string
    pageUrl?: string
  }>(event)

  const message = String(body?.message ?? '').trim()
  if (message.length < 5 || message.length > 2000) {
    throw createError({ statusCode: 400, message: 'Please describe the error (5–2000 characters).' })
  }

  const db = useDb()
  const [test] = await db.select({
    id: tests.id,
    slug: tests.slug,
    title: tests.title,
    module: tests.module
  }).from(tests).where(eq(tests.slug, slug)).limit(1)
  if (!test) throw createError({ statusCode: 404, message: 'Test not found' })
  const exam = examOfModule(test.module)

  const skill = String(body?.skill ?? '').toUpperCase().slice(0, 20) || 'TEST'
  const partLabel = String(body?.partLabel ?? '').trim().slice(0, 60) || null
  const qNum = body?.questionNumber != null && String(body.questionNumber).trim() !== ''
    ? String(body.questionNumber).trim().slice(0, 24)
    : null
  const categoryKey = body?.category && CATEGORIES[body.category] ? body.category : 'other'
  const categoryLabel = CATEGORIES[categoryKey]!
  const pageUrl = String(body?.pageUrl ?? '').trim().slice(0, 300) || `/tests/${test.slug}/${skill.toLowerCase()}`

  let reporterLine = 'Guest'
  let contact: string | null = null
  if (user) {
    const [u] = await db.select({ name: users.name, email: users.email, telegramUsername: users.telegramUsername })
      .from(users).where(eq(users.id, user.id)).limit(1)
    const handle = u?.telegramUsername ? `@${u.telegramUsername}` : u?.email || null
    reporterLine = [u?.name || 'Student', handle].filter(Boolean).join(' · ')
    contact = handle
  }

  const locationBits = [skill, partLabel, qNum ? `Q${qNum}` : null].filter(Boolean).join(' · ')
  const subject = `[Test Error] ${test.title} (${locationBits})`.slice(0, 160)
  const storedMessage = `Category: ${categoryLabel}\nTest: ${test.title} (${exam})\nLocation: ${locationBits}\n\n${message}`.slice(0, 3000)

  const [created] = await db.insert(supportFeedback).values({
    userId: user?.id ?? null,
    kind: 'bug',
    subject,
    message: storedMessage,
    pageUrl,
    contact
  }).returning({ id: supportFeedback.id })

  const tgText = [
    `🚨 <b>Test Error Report</b>`,
    `<b>Test:</b> ${escapeTelegramHtml(test.title)} (${escapeTelegramHtml(exam)})`,
    `<b>Location:</b> ${escapeTelegramHtml(locationBits)}`,
    `<b>Issue:</b> ${escapeTelegramHtml(categoryLabel)}`,
    `<b>Reported by:</b> ${escapeTelegramHtml(reporterLine)}`,
    '',
    escapeTelegramHtml(message)
  ].join('\n')

  const notified = await notifyAdminsTelegram({
    text: tgText,
    path: `/builder/tests/${test.id}`,
    button: 'Open test in Builder'
  })

  return { ok: true, id: created?.id ?? null, notifiedAdmins: notified }
})
