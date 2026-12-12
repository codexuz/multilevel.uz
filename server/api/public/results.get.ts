// The landing page's results: live numbers and learners' stories for a language.
export default defineEventHandler(async (event) => {
  const q = getQuery(event)
  const locale = typeof q.locale === 'string' && ['uz', 'ru', 'en'].includes(q.locale) ? q.locale : 'uz'
  return publicResults(locale)
})
