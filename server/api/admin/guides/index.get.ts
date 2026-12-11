// Every video guide, those shown nowhere yet too (admins).
export default defineEventHandler(async (event): Promise<VideoGuide[]> => {
  await requireAdmin(event)
  return listGuides()
})
