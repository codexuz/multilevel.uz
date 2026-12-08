import { createHmac, timingSafeEqual } from 'node:crypto'
import nodemailer, { type Transporter } from 'nodemailer'
import type { Locale } from './messages'

/**
 * Email through any SMTP service (Resend, Brevo, Amazon SES, Mailgun, Gmail…), set up with
 * SMTP_URL (smtps://user:pass@host:465) or SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS, and MAIL_FROM
 * ("Mockmee <noreply@mockmee.uz>"). Without them email is simply off.
 *
 * Notifications are the same messages the Telegram bot sends (they are already small HTML), laid
 * out as an email with a button and a link to turn emails off.
 */

let transport: Transporter | null = null

export function emailEnabled() {
  return !!process.env.MAIL_FROM && !!(process.env.SMTP_URL || process.env.SMTP_HOST)
}

function transporter() {
  if (transport) return transport
  const url = process.env.SMTP_URL
  const port = Number(process.env.SMTP_PORT || 587)
  transport = url
    ? nodemailer.createTransport(url, { pool: true, maxConnections: 3 } as any)
    : nodemailer.createTransport({
        pool: true,
        maxConnections: 3,
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined
      })
  return transport
}

export interface Email {
  to: string
  subject: string
  html: string
  text: string
  /** Link that turns notification emails off (also offered to mail apps as one-click unsubscribe). */
  unsubscribeUrl?: string
}

export async function sendEmail(m: Email) {
  if (!emailEnabled()) return false
  try {
    await transporter().sendMail({
      from: process.env.MAIL_FROM,
      replyTo: process.env.MAIL_REPLY_TO || undefined,
      to: m.to,
      subject: m.subject,
      html: m.html,
      text: m.text,
      headers: m.unsubscribeUrl
        ? { 'List-Unsubscribe': `<${m.unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
        : undefined
    })
    return true
  } catch (e) {
    console.warn('[email] not sent:', (e as Error).message)
    return false
  }
}

// ---------- turning emails off from a link ----------

const secret = () => String(useRuntimeConfig().jwtAccessSecret || process.env.JWT_ACCESS_SECRET || 'dev-secret')
const sign = (userId: string) => createHmac('sha256', secret()).update(`email-off:${userId}`).digest('hex').slice(0, 24)

export const unsubscribeToken = sign

export function checkUnsubscribe(userId: string, token: string) {
  const want = Buffer.from(sign(userId))
  const got = Buffer.from(String(token))
  return want.length === got.length && timingSafeEqual(want, got)
}

// ---------- the notification email ----------

const FOOTER = {
  why: {
    en: 'You get this email because you have a Mockmee account.',
    uz: 'Bu xat sizga Mockmee’da hisobingiz borligi uchun keldi.',
    ru: 'Вы получили это письмо, потому что у вас есть аккаунт на Mockmee.'
  },
  off: { en: 'Turn off emails', uz: 'Xatlarni o‘chirish', ru: 'Отключить письма' },
  telegram: {
    en: 'Prefer Telegram? Connect our bot in Settings.',
    uz: 'Telegram qulayroqmi? Sozlamalarda botimizni ulang.',
    ru: 'Удобнее Telegram? Подключите бота в настройках.'
  }
} as const

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': '\'' }
const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, m => ENTITIES[m]!)
const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** Telegram's HTML (b, i, u, s, a, code, pre, blockquote) is valid email HTML once lines become <br>. */
function body(html: string) {
  return html
    .replace(/<\/?tg-[^>]*>/g, '')
    .replace(/<blockquote[^>]*>/g, '<blockquote style="margin:8px 0;padding:4px 12px;border-left:3px solid #c7d2fe;color:#475569">')
    .replace(/\n/g, '<br>')
}

/** The first line of the message, without formatting, is the subject. */
export function subjectOf(html: string) {
  const first = plain(html).split('\n').map(s => s.trim()).find(Boolean) ?? 'Mockmee'
  return first.length > 110 ? `${first.slice(0, 107)}…` : first
}

export interface EmailContent {
  /** Telegram-style HTML: the first line is the subject. */
  text: string
  url: string | null
  button: string
  imageUrl?: string | null
}

export function renderNotification(l: Locale, m: EmailContent, site: string, unsubscribeUrl: string) {
  const html = `<!doctype html>
<html lang="${l}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${attr(subjectOf(m.text))}</title></head>
<body style="margin:0;padding:0;background:#f4f5fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5fb;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td style="padding:0 4px 16px"><a href="${attr(site)}" style="text-decoration:none;color:#4f46e5;font-weight:700;font-size:18px">Mockmee</a></td></tr>
<tr><td style="background:#ffffff;border-radius:16px;padding:28px 24px;border:1px solid #e5e7f0;font-size:15px;line-height:1.6">
${m.imageUrl ? `<img src="${attr(m.imageUrl)}" alt="" width="472" style="display:block;width:100%;max-width:472px;height:auto;border-radius:12px;margin:0 0 18px">` : ''}${body(m.text)}
${m.url ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:22px"><tr><td style="background:#4f46e5;border-radius:12px"><a href="${attr(m.url)}" style="display:inline-block;padding:12px 22px;color:#ffffff;text-decoration:none;font-weight:600">${plain(m.button)}</a></td></tr></table>` : ''}
</td></tr>
<tr><td style="padding:16px 4px;font-size:12px;line-height:1.6;color:#64748b">
${FOOTER.why[l]} ${FOOTER.telegram[l]}<br><a href="${attr(unsubscribeUrl)}" style="color:#64748b">${FOOTER.off[l]}</a>
</td></tr>
</table></td></tr></table></body></html>`
  const text = `${plain(m.text)}${m.url ? `\n\n${plain(m.button)}: ${m.url}` : ''}\n\n—\n${FOOTER.why[l]}\n${FOOTER.off[l]}: ${unsubscribeUrl}`
  return { subject: subjectOf(m.text), html, text }
}

// ---------- one user ----------

const siteUrl = () => String(useRuntimeConfig().public.siteUrl || 'https://mockmee.uz').replace(/\/$/, '')
export const unsubscribeUrl = (userId: string) => `${siteUrl()}/api/email/unsubscribe?u=${userId}&t=${unsubscribeToken(userId)}`

/** Sends one user an email in their language, with their own "Turn off emails" link. */
export function emailUser(user: { id: string, email: string }, l: Locale, m: EmailContent) {
  const off = unsubscribeUrl(user.id)
  return sendEmail({ to: user.email, ...renderNotification(l, m, siteUrl(), off), unsubscribeUrl: off })
}
