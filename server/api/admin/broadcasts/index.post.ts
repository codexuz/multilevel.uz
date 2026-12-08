import { broadcasts } from '../../../database/schema'

// Sends a broadcast: { texts: { uz?, ru?, en? }, imageUrl?, buttonText?, buttonUrl?, audience, via?, channelIds? }
// (via: TELEGRAM, EMAIL or BOTH). Saved at once and sent in the background; the list shows its progress.
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const body = (await readBody(event)) ?? {}
  const via = broadcastVia(body.via)
  const wantsChannels = Array.isArray(body.channelIds) && body.channelIds.length > 0
  checkVia(via, wantsChannels)
  const d = draftOf(body)
  const audience = broadcastAudience(body.audience)
  const channelIds = wantsChannels ? await pickChannels(body.channelIds) : null
  const { telegram, email } = await countAudience(audience, via)
  const [row] = await useDb().insert(broadcasts).values({ ...d, audience, via, channelIds, total: telegram, emailTotal: email, createdById: admin.id }).returning()
  runBroadcast(row!.id).catch(e => console.error('[broadcast]', e?.message ?? e))
  return row
})
