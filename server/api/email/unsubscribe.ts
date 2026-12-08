import { eq } from 'drizzle-orm'
import { users } from '../../database/schema'
import { asLocale, type Locale } from '../../utils/messages'

/**
 * The "Turn off emails" link in every notification email. Opening it shows a button (mail
 * scanners open links on their own, so a plain visit changes nothing); the button, or a mail app's
 * one-click unsubscribe, POSTs here and turns notification emails off.
 */

const T = {
  ask: { en: 'Turn off Mockmee emails?', uz: 'Mockmee xatlari o‘chirilsinmi?', ru: 'Отключить письма Mockmee?' },
  askText: {
    en: 'You will stop getting emails about homework, marks and lessons, and news from Mockmee. You can turn them on again in Settings.',
    uz: 'Vazifalar, baholar, darslar haqidagi xatlar va Mockmee yangiliklari kelmaydi. Ularni Sozlamalarda qayta yoqishingiz mumkin.',
    ru: 'Вы перестанете получать письма о заданиях, оценках и уроках, а также новости Mockmee. Их можно снова включить в настройках.'
  },
  button: { en: 'Turn off emails', uz: 'Xatlarni o‘chirish', ru: 'Отключить письма' },
  done: { en: 'Emails are off', uz: 'Xatlar o‘chirildi', ru: 'Письма отключены' },
  doneText: {
    en: 'We will not email you notifications any more. You can turn them on again in Settings.',
    uz: 'Endi sizga bildirishnoma xatlari yuborilmaydi. Ularni Sozlamalarda qayta yoqishingiz mumkin.',
    ru: 'Мы больше не будем присылать уведомления на почту. Их можно снова включить в настройках.'
  },
  bad: { en: 'This link does not work', uz: 'Bu havola ishlamaydi', ru: 'Ссылка не работает' },
  badText: {
    en: 'Open Settings on Mockmee to turn emails off.',
    uz: 'Xatlarni o‘chirish uchun Mockmee’da Sozlamalarni oching.',
    ru: 'Откройте настройки на Mockmee, чтобы отключить письма.'
  },
  settings: { en: 'Open Settings', uz: 'Sozlamalarni ochish', ru: 'Открыть настройки' }
} as const

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

function page(l: Locale, title: string, text: string, action: string) {
  return `<!doctype html><html lang="${l}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>
:root{color-scheme:light dark;--bg:#f4f5fb;--card:#fff;--line:#e5e7f0;--ink:#0f172a;--muted:#64748b;--accent:#4f46e5}
@media (prefers-color-scheme:dark){:root{--bg:#0b1020;--card:#141a2e;--line:#262e47;--ink:#e2e8f0;--muted:#94a3b8;--accent:#818cf8}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;padding:16px;box-sizing:border-box}
.c{max-width:420px;width:100%;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:28px 24px}
h1{font-size:20px;margin:0 0 8px}p{color:var(--muted);line-height:1.6;margin:0 0 20px}
button,a.b{display:inline-block;border:0;border-radius:12px;padding:12px 20px;font-weight:600;font-size:15px;font-family:inherit;background:var(--accent);color:#fff;text-decoration:none;cursor:pointer}
.brand{font-weight:700;color:var(--accent);margin-bottom:16px;display:block;text-decoration:none}
</style></head><body><main class="c"><a class="brand" href="/">Mockmee</a><h1>${esc(title)}</h1><p>${esc(text)}</p>${action}</main></body></html>`
}

export default defineEventHandler(async (event) => {
  const method = event.method
  if (method !== 'GET' && method !== 'POST') throw createError({ statusCode: 405 })
  const q = getQuery(event)
  const userId = String(q.u ?? '')
  const token = String(q.t ?? '')
  const valid = /^[0-9a-f-]{36}$/i.test(userId) && checkUnsubscribe(userId, token)
  const [u] = valid ? await useDb().select({ id: users.id, locale: users.locale }).from(users).where(eq(users.id, userId)).limit(1) : []
  const l = asLocale(u?.locale ?? getHeader(event, 'accept-language')?.slice(0, 2))
  setHeader(event, 'content-type', 'text/html; charset=utf-8')
  setHeader(event, 'cache-control', 'no-store')

  if (!u) {
    setResponseStatus(event, 400)
    return page(l, T.bad[l], T.badText[l], `<a class="b" href="/settings">${esc(T.settings[l])}</a>`)
  }
  if (method === 'POST') {
    await useDb().update(users).set({ emailNotify: false, updatedAt: new Date() }).where(eq(users.id, u.id))
    return page(l, T.done[l], T.doneText[l], `<a class="b" href="/settings">${esc(T.settings[l])}</a>`)
  }
  const self = `/api/email/unsubscribe?u=${encodeURIComponent(userId)}&t=${encodeURIComponent(token)}`
  return page(l, T.ask[l], T.askText[l], `<form method="post" action="${esc(self)}"><button type="submit">${esc(T.button[l])}</button></form>`)
})
