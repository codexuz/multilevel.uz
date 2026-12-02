export default defineEventHandler(async (event) => {
  const viewer = await optionalUser(event)
  return grammarIslands(viewer)
})
