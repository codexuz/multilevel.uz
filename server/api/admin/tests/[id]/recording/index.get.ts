// The Listening section's full recording: its transcript, the running job and each part's place in it (full-recording.ts).
export default defineEventHandler(async (event) => {
  const user = await requireTeacher(event)
  const id = getRouterParam(event, 'id')!
  await assertCanManageTest(user, id)
  return recordingState(id)
})
