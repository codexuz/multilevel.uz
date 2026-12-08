// The email a reader of `lang` would get from this draft: { subject, html } for the admin page's preview.
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const body = (await readBody(event)) ?? {}
  const d = draftOf(body)
  const l = asLocale(body.lang)
  const text = formatBroadcast(d.texts[l] ?? d.texts.uz ?? d.texts.ru ?? d.texts.en ?? '')
  const site = String(useRuntimeConfig().public.siteUrl || 'https://mockmee.uz').replace(/\/$/, '')
  const { subject, html } = renderNotification(l, { text, url: d.buttonUrl, button: d.buttonText ?? '', imageUrl: d.imageUrl }, site, `${site}/settings`)
  return { subject, html }
})
