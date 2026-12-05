// Unsplash photos for the media picker: ?q=…&page=… (popular ones without q).
export default defineEventHandler(async (event) => {
  await requireTeacher(event)
  const q = getQuery(event)
  return searchStockPhotos(typeof q.q === 'string' ? q.q : '', Number(q.page) || 1)
})
