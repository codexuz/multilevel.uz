// The Discover catalogue: public decks and grammar topics, for signed-in users only.
export default defineEventHandler(async (event) => {
  await requireUser(event)
  const q = getQuery(event)
  return discoverCatalog({
    q: typeof q.q === 'string' ? q.q : undefined,
    kind: typeof q.kind === 'string' ? q.kind : undefined,
    level: typeof q.level === 'string' ? q.level : undefined,
    category: typeof q.category === 'string' ? q.category : undefined
  })
})
