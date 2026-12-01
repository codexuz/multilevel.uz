import { sendPush } from '../../utils/firebase'

/** Sends a test browser push notification to the signed-in user's registered devices. */
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const res = await sendPush([user.id], {
    title: 'Mockmee',
    body: 'Browser push notifications are working on this device.',
    data: { url: '/settings' }
  })
  return res
})
