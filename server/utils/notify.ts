import { and, eq, isNotNull } from 'drizzle-orm'
import { users } from '../database/schema'
import { telegramApi, telegramBotToken } from './telegram'
import { sendPush } from './firebase'
import { MSG, asLocale, criterionLabel, typeLabel, type Locale, type Offer } from './messages'
import { emailEnabled, renderNotification, sendEmail, unsubscribeToken } from './email'

/**
 * Messages from the Telegram bot to a user who signed in with Telegram (they allowed the bot to
 * write when they did) and has not turned them off in Settings. Best effort: a user who blocked
 * the bot, or a bot that is not set up, is skipped quietly.
 */

const siteUrl = () => String(useRuntimeConfig().public.siteUrl || 'https://mockmee.uz').replace(/\/$/, '')

type Message = { text: string, path?: string, button?: string }

export const escapeTelegramHtml = (s: string) => s
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')

/** Sends a message, built in the user's language when `message` is a function of it. */
export async function notifyTelegram(userId: string, message: Message | ((l: Locale) => Message)) {
  if (!telegramBotToken()) return false
  const [u] = await useDb().select({ telegramId: users.telegramId, notify: users.telegramNotify, locale: users.locale }).from(users).where(eq(users.id, userId)).limit(1)
  if (!u?.telegramId || !u.notify) return false
  const m = typeof message === 'function' ? message(asLocale(u.locale)) : message
  const url = m.path ? `${siteUrl()}${m.path}` : null
  const res = await telegramApi('sendMessage', {
    chat_id: u.telegramId,
    text: m.text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    ...(url ? { reply_markup: { inline_keyboard: [[{ text: m.button || MSG.open[asLocale(u.locale)], url }]] } } : {})
  }).catch((e: any) => ({ ok: false, error_code: e?.data?.error_code ?? e?.statusCode, description: e?.data?.description || e?.message }))
  if (!res.ok) {
    console.warn('[notify] Telegram message not sent:', res.description)
    // 403: they blocked the bot (or never let it write); the site asks them to join again.
    if ((res as { error_code?: number }).error_code === 403) await useDb().update(users).set({ telegramBotJoined: false }).where(eq(users.id, userId))
  }
  return res.ok
}

/** Emails the message to a user with an email address who has not turned notification emails off. */
export async function notifyEmail(userId: string, message: Message | ((l: Locale) => Message)) {
  if (!emailEnabled()) return false
  const [u] = await useDb().select({ email: users.email, notify: users.emailNotify, locale: users.locale }).from(users).where(eq(users.id, userId)).limit(1)
  if (!u?.email || !u.notify) return false
  const l = asLocale(u.locale)
  const m = typeof message === 'function' ? message(l) : message
  const off = `${siteUrl()}/api/email/unsubscribe?u=${userId}&t=${unsubscribeToken(userId)}`
  const mail = renderNotification(l, { text: m.text, url: m.path ? `${siteUrl()}${m.path}` : null, button: m.button || MSG.open[l] }, siteUrl(), off)
  return sendEmail({ to: u.email, ...mail, unsubscribeUrl: off })
}

/**
 * A message to one user: on Telegram when the bot can reach them, otherwise by email (so students
 * who signed in with Google and never joined the bot still hear about new homework, marks and
 * lessons). True when either got through.
 */
export async function notifyUser(userId: string, message: Message | ((l: Locale) => Message)) {
  if (await notifyTelegram(userId, message).catch(() => false)) return true
  return notifyEmail(userId, message).catch(() => false)
}

/**
 * Sends an admin alert via the Telegram bot to TELEGRAM_ADMIN_CHAT_ID (if set) and all admin users
 * who have a linked Telegram account. Returns the number of chats successfully notified.
 */
export async function notifyAdminsTelegram(message: Message): Promise<number> {
  if (!telegramBotToken()) return 0
  const chatIds = new Set<string>()
  const envChats = (process.env.TELEGRAM_ADMIN_CHAT_ID || '').split(',').map(s => s.trim()).filter(Boolean)
  for (const id of envChats) chatIds.add(id)

  const admins = await useDb()
    .select({ telegramId: users.telegramId })
    .from(users)
    .where(and(eq(users.role, 'admin'), isNotNull(users.telegramId)))
  for (const a of admins) {
    if (a.telegramId) chatIds.add(String(a.telegramId))
  }

  if (!chatIds.size) return 0
  const url = message.path ? `${siteUrl()}${message.path}` : null
  let sent = 0
  await Promise.all([...chatIds].map(async (chatId) => {
    const res = await telegramApi('sendMessage', {
      chat_id: chatId,
      text: message.text,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...(url ? { reply_markup: { inline_keyboard: [[{ text: message.button || 'Open', url }]] } } : {})
    }).catch((e: any) => ({ ok: false, description: e?.data?.description || e?.message }))
    if (res.ok) sent++
    else console.warn('[notify-admin] Telegram alert not sent:', res.description)
  }))
  return sent
}

export const notifyMarked = (userId: string, attemptId: string, skill: string, score: number, cefr: string, band = false) => notifyUser(userId, l => ({
  text: MSG.marked(l, skill, score, cefr, band), path: `/results/${attemptId}`, button: MSG.markedButton[l]
}))

export const notifyAiReview = async (userId: string, reviewId: string, attemptId: string | null, score: number, cefr: string, skill = 'WRITING', band = false) => {
  const path = attemptId ? `/results/${attemptId}` : `/feedback/${reviewId}`
  void sendPush([userId], {
    title: 'Your AI feedback is ready',
    body: `Estimated ${skill === 'SPEAKING' ? 'Speaking' : 'Writing'} ${band ? `band ${Number(score).toFixed(1)}` : `${score}/75`} (${cefr}).`,
    data: { url: path }
  }).catch(() => {})
  return notifyUser(userId, l => ({
    text: MSG.aiReview(l, skill, score, cefr, band), path, button: MSG.aiReviewButton[l]
  }))
}

export const notifyInviteReward = async (userId: string, credits: number) => {
  void sendPush([userId], {
    title: `+${credits} credit${credits === 1 ? '' : 's'} earned`,
    body: 'A friend you invited finished their first test.',
    data: { url: '/earn' }
  }).catch(() => {})
  return notifyUser(userId, l => ({
    text: MSG.inviteReward(l, credits), path: '/earn', button: MSG.inviteRewardButton[l]
  }))
}

/** A promo offer is worded in the user's language when it is sent. */
type OfferOf = ((l: Locale) => Offer) | null

export const notifyPremiumEnding = (userId: string, endsAt: Date, offer: OfferOf) => notifyUser(userId, l => ({
  text: MSG.premiumEnding(l, endsAt, offer?.(l) ?? null), path: `/pricing${offer ? `?promo=${offer(l).code}` : ''}`, button: MSG.premiumEndingButton[l]
}))

export const notifyPremiumEnded = (userId: string, offer: OfferOf) => notifyUser(userId, l => ({
  text: MSG.premiumEnded(l, offer?.(l) ?? null), path: `/pricing${offer ? `?promo=${offer(l).code}` : ''}`, button: MSG.premiumEndedButton[l]
}))

interface PlanGoal { kind: 'SECTION' | 'TYPE' | 'CRITERION', skill: string, focus?: { key: string }, done: boolean, to: string }

export function notifyPlan(userId: string, kind: 'MILESTONE' | 'TODAY' | 'NUDGE', daysLeft: number, plan: { goals: PlanGoal[], week: { practisedDays: number, aimDays: number } } | null) {
  return notifyTelegram(userId, (l) => {
    if (kind === 'TODAY') return { text: MSG.planToday[l] }
    const next = plan?.goals.find(g => !g.done)
    const what = next?.kind === 'TYPE' ? typeLabel(l, next.focus?.key ?? '') : next?.kind === 'CRITERION' ? criterionLabel(l, next.focus?.key ?? '') : ''
    const label = next ? (next.kind === 'SECTION' ? MSG.goalSection(l, next.skill) : MSG.goalPractise(l, next.skill, what)) : null
    return {
      text: `${kind === 'MILESTONE' ? MSG.planMilestone(l, daysLeft) : MSG.planNudge(l, daysLeft)}${plan ? MSG.planWeek(l, plan.week.practisedDays, plan.week.aimDays) : ''}${label ? MSG.planNext(l, label) : ''}`,
      path: next?.to ?? '/results',
      button: next ? MSG.planStart[l] : MSG.planSee[l]
    }
  })
}
