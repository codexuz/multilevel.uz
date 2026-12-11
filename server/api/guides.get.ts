// Every video guide with the pages it shows on, for anyone: each page shows the ones for its part and path.
export default defineEventHandler(async (): Promise<VideoGuide[]> => {
  const guides = await listGuides()
  return guides.filter(g => g.pages.length)
})
