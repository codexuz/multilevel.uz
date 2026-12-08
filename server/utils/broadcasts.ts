import { and, desc, eq, gt, inArray, isNotNull, isNull, notInArray, or, sql } from 'drizzle-orm'
import { broadcasts, users } from '../database/schema'
import { asLocale, escapeHtml, type Locale } from './messages'
import { telegramApi, telegramBotToken } from './telegram'
import { postChannels } from './channels'
import { emailEnabled, emailUser } from './email'

/**
 * Broadcasts: news and updates an admin sends to everyone, or to students, teachers, one exam's
 * candidates or one language's readers:
 * - TELEGRAM: through the bot, to those it may write to (connected Telegram, notifications on, have
 *   not blocked it); and, if picked, to the Telegram channels;
 * - EMAIL: to everyone with an email address who has not turned emails off;
 * - BOTH: Telegram, and email to those the bot cannot reach (nobody gets it twice).
 * Each user gets the message in their language when it was written in it, else the first one written.
 * Sent in the background (Telegram about 25 a second, email MAIL_RATE_PER_SECOND, 10 by default); the
 * admin page shows how far each has got.
 */

export const BROADCAST_ROLES = ['ALL', 'STUDENTS', 'TEACHERS'] as const
export const BROADCAST_VIA = ['TELEGRAM', 'EMAIL', 'BOTH'] as const
export type Via = (typeof BROADCAST_VIA)[number]
export const broadcastVia = (v: unknown): Via => (BROADCAST_VIA as readonly unknown[]).includes(v) ? v as Via : 'TELEGRAM'
const byTelegram = (v: Via) => v !== 'EMAIL'
const byEmail = (v: Via) => v !== 'TELEGRAM'
export interface Audience { role: (typeof BROADCAST_ROLES)[number], exam: 'ANY' | Exam, locale: 'ANY' | Locale }
export interface Draft { texts: Partial<Record<Locale, string>>, imageUrl: string | null, buttonText: string | null, buttonUrl: string | null }

const TEACHING: (typeof users.role.enumValues)[number][] = ['teacher', 'center_owner', 'admin']
const siteUrl = () => String(useRuntimeConfig().public.siteUrl || 'https://mockmee.uz').replace(/\/$/, '')
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** The admin's text as Telegram HTML: escaped, then **bold**, _italic_ and [text](https://link). */
export function formatBroadcast(text: string) {
  return escapeHtml(text.trim())
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])_(.+?)_(?=[\s).,!?]|$)/gm, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label: string, url: string) => `<a href="${url.replace(/"/g, '&quot;')}">${label}</a>`)
}

export function broadcastAudience(body: any): Audience {
  const a = body && typeof body === 'object' ? body : {}
  return {
    role: BROADCAST_ROLES.includes(a.role) ? a.role : 'ALL',
    exam: isExam(a.exam) ? a.exam : 'ANY',
    locale: a.locale === 'uz' || a.locale === 'ru' || a.locale === 'en' ? a.locale : 'ANY'
  }
}

/** A message from a request: at least one language, short enough for Telegram, a safe button link. */
export function draftOf(body: any): Draft {
  const texts: Draft['texts'] = {}
  const imageUrl = /^https?:\/\/\S+$/i.test(String(body?.imageUrl ?? '').trim()) ? String(body.imageUrl).trim() : null
  const max = imageUrl ? 1000 : 3800
  for (const l of ['uz', 'ru', 'en'] as const) {
    const s = String(body?.texts?.[l] ?? '').trim()
    if (!s) continue
    if (s.length > max) throw createError({ statusCode: 400, message: `The ${l} text is too long (at most ${max} characters${imageUrl ? ' with a picture' : ''})` })
    texts[l] = s
  }
  if (!Object.keys(texts).length) throw createError({ statusCode: 400, message: 'Write the message in at least one language' })
  const buttonText = String(body?.buttonText ?? '').trim().slice(0, 40) || null
  const raw = String(body?.buttonUrl ?? '').trim()
  const buttonUrl = raw ? (raw.startsWith('/') ? `${siteUrl()}${raw}` : /^https?:\/\//i.test(raw) ? raw : null) : null
  if (raw && !buttonUrl) throw createError({ statusCode: 400, message: 'The button link starts with https:// or / (a page of the site)' })
  return { texts, imageUrl, buttonText: buttonText && buttonUrl ? buttonText : null, buttonUrl: buttonText && buttonUrl ? buttonUrl : null }
}

/** The text a reader gets: in their language if written, else the first written (uz, ru, en). */
const textFor = (d: Draft, l: Locale) => d.texts[l] ?? d.texts.uz ?? d.texts.ru ?? d.texts.en ?? ''

const chosen = (a: Audience) => and(
  eq(users.banned, false),
  a.role === 'STUDENTS' ? notInArray(users.role, TEACHING) : a.role === 'TEACHERS' ? inArray(users.role, TEACHING) : undefined,
  a.exam !== 'ANY' ? eq(users.exam, a.exam) : undefined,
  a.locale !== 'ANY' ? eq(users.locale, a.locale) : undefined
)
const onBot = and(isNotNull(users.telegramId), eq(users.telegramNotify, true), eq(users.telegramBotJoined, true))
const offBot = or(isNull(users.telegramId), eq(users.telegramNotify, false), eq(users.telegramBotJoined, false))

/** Those the bot may write to. */
const reachable = (a: Audience) => and(chosen(a), onBot)
/** Those with an email who left emails on; with BOTH, only those the bot cannot reach. */
const mailable = (a: Audience, via: Via) => and(chosen(a), isNotNull(users.email), eq(users.emailNotify, true), via === 'BOTH' ? offBot : undefined)

async function countWhere(where: ReturnType<typeof and>) {
  const [row] = await useDb().select({ n: sql<number>`count(*)::int` }).from(users).where(where)
  return row?.n ?? 0
}

/** How many a broadcast reaches on Telegram and by email. */
export async function countAudience(a: Audience, via: Via = 'TELEGRAM') {
  const [telegram, email] = await Promise.all([
    byTelegram(via) ? countWhere(reachable(a)) : 0,
    byEmail(via) ? countWhere(mailable(a, via)) : 0
  ])
  return { telegram, email }
}

/** One message to one chat (a user or a channel). */
async function deliver(chat: string, d: Draft, l: Locale) {
  const text = formatBroadcast(textFor(d, l))
  const reply_markup = d.buttonText && d.buttonUrl ? { inline_keyboard: [[{ text: d.buttonText, url: d.buttonUrl }]] } : undefined
  return d.imageUrl
    ? telegramApi('sendPhoto', { chat_id: chat, photo: d.imageUrl, caption: text, parse_mode: 'HTML', ...(reply_markup ? { reply_markup } : {}) })
    : telegramApi('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', link_preview_options: { is_disabled: !!reply_markup }, ...(reply_markup ? { reply_markup } : {}) })
}

/** One email: the same text, picture and button as on Telegram; the first line is the subject. */
const deliverEmail = (u: { id: string, email: string }, d: Draft, l: Locale) =>
  emailUser(u, l, { text: formatBroadcast(textFor(d, l)), url: d.buttonUrl, button: d.buttonText ?? '', imageUrl: d.imageUrl })

/** Who may be sent a broadcast this way: the bot and/or email are set up. */
export function checkVia(via: Via, channels = false) {
  if ((byTelegram(via) || channels) && !telegramBotToken()) throw createError({ statusCode: 503, message: 'The Telegram bot is not set up on this site' })
  if (byEmail(via) && !emailEnabled()) throw createError({ statusCode: 503, message: 'Email is not set up on this site (SMTP settings)' })
}

/** The draft sent to the admin alone (their Telegram and/or inbox), to see it as everyone will. */
export async function sendTestBroadcast(adminId: string, d: Draft, via: Via = 'TELEGRAM') {
  checkVia(via)
  const [me] = await useDb().select({ chat: users.telegramId, email: users.email, locale: users.locale }).from(users).where(eq(users.id, adminId)).limit(1)
  const l = asLocale(me?.locale)
  const done = { telegram: false, email: false }
  if (byTelegram(via) && me?.chat) {
    const res = await deliver(me.chat, d, l).catch((e: any) => ({ ok: false, description: e?.message }))
    if (!res.ok) throw createError({ statusCode: 502, message: `Telegram refused it: ${res.description ?? 'unknown error'}` })
    done.telegram = true
  }
  if (byEmail(via) && me?.email) {
    if (!await deliverEmail({ id: adminId, email: me.email }, d, l)) throw createError({ statusCode: 502, message: 'The email service refused it (see the server log)' })
    done.email = true
  }
  if (!done.telegram && !done.email) {
    throw createError({ statusCode: 400, message: via === 'EMAIL' ? 'Your account has no email address for a test' : 'Connect your own Telegram (Settings) to get a test message' })
  }
  return done
}

/** Sends a saved broadcast in the background: to its channels, then to every reader, page by page. */
export async function runBroadcast(id: string) {
  const db = useDb()
  const [b] = await db.select().from(broadcasts).where(eq(broadcasts.id, id)).limit(1)
  if (!b) return
  const d: Draft = { texts: b.texts as Draft['texts'], imageUrl: b.imageUrl, buttonText: b.buttonText, buttonUrl: b.buttonUrl }
  const via = broadcastVia(b.via)
  const audience = broadcastAudience(b.audience)
  let sent = 0
  let failed = 0
  let emailSent = 0
  let emailFailed = 0
  const save = () => db.update(broadcasts).set({ sent, failed, emailSent, emailFailed }).where(eq(broadcasts.id, id))
  try {
    if (b.channelIds?.length) {
      const channels = (await postChannels()).filter(c => b.channelIds!.includes(c.id))
      for (const c of channels) {
        const res = await deliver(c.chat, d, c.locale).catch(() => ({ ok: false }))
        if (!res.ok) console.warn(`[broadcast] channel ${c.chat} refused it`)
        await sleep(40)
      }
    }
    const where = reachable(audience)
    let after = '00000000-0000-0000-0000-000000000000'
    for (; byTelegram(via);) {
      const page = await db.select({ id: users.id, chat: users.telegramId, locale: users.locale }).from(users)
        .where(and(where, gt(users.id, after))).orderBy(users.id).limit(500)
      if (!page.length) break
      for (const u of page) {
        const res = await deliver(u.chat!, d, asLocale(u.locale)).catch((e: any) => ({ ok: false, error_code: e?.statusCode }))
        if (res.ok) sent++
        else {
          failed++
          // Blocked the bot: the site asks them to join again, and later broadcasts skip them.
          if ((res as { error_code?: number }).error_code === 403) await db.update(users).set({ telegramBotJoined: false }).where(eq(users.id, u.id))
        }
        if ((sent + failed) % 25 === 0) await save()
        await sleep(40)
      }
      after = page[page.length - 1]!.id
    }
    // Email after Telegram: with BOTH, whoever turned out to have blocked the bot gets it by email.
    if (byEmail(via) && emailEnabled()) {
      const gap = 1000 / Math.max(1, Number(process.env.MAIL_RATE_PER_SECOND) || 10)
      const mailWhere = mailable(audience, via)
      after = '00000000-0000-0000-0000-000000000000'
      for (;;) {
        const page = await db.select({ id: users.id, email: users.email, locale: users.locale }).from(users)
          .where(and(mailWhere, gt(users.id, after))).orderBy(users.id).limit(500)
        if (!page.length) break
        for (const u of page) {
          if (await deliverEmail({ id: u.id, email: u.email! }, d, asLocale(u.locale)).catch(() => false)) emailSent++
          else emailFailed++
          if ((emailSent + emailFailed) % 25 === 0) await save()
          await sleep(gap)
        }
        after = page[page.length - 1]!.id
      }
    }
  } catch (e: any) {
    console.error('[broadcast] stopped:', e?.message ?? e)
  }
  await db.update(broadcasts).set({ sent, failed, emailSent, emailFailed, status: 'DONE', finishedAt: new Date() }).where(eq(broadcasts.id, id))
}

export async function recentBroadcasts() {
  return useDb().select().from(broadcasts).orderBy(desc(broadcasts.createdAt)).limit(30)
}
