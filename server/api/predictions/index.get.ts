// The prediction tests, by the exam month they predict ({ exam }): open to look at, premium to sit.
export default defineEventHandler(async (event) => {
  const user = await optionalUser(event)
  const q = getQuery(event)
  const exam = q.exam === 'IELTS' || q.exam === 'MULTILEVEL' ? q.exam : null
  return predictionsFor(user, exam)
})
