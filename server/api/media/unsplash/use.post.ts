// A teacher picked an Unsplash photo: Unsplash is told, as its guidelines ask. { downloadLocation }
export default defineEventHandler(async (event) => {
  await requireTeacher(event)
  const body = (await readBody<{ downloadLocation?: string }>(event)) ?? {}
  return reportStockPhotoUse(body.downloadLocation)
})
