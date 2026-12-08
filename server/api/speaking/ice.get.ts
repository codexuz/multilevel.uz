// How browsers reach each other for voice: public STUN servers, and a TURN relay when one is set up
// (SPEAKING_TURN_URLS/USERNAME/CREDENTIAL, or Cloudflare Calls TURN with CLOUDFLARE_TURN_KEY_ID and
// CLOUDFLARE_TURN_API_TOKEN). Without TURN most home and mobile networks still connect; some strict
// school or office networks need it.
interface Ice { urls: string | string[], username?: string, credential?: string }

export default defineEventHandler(async (event) => {
  await requireUser(event)
  const servers: Ice[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }]
  const urls = (process.env.SPEAKING_TURN_URLS || '').split(',').map(s => s.trim()).filter(Boolean)
  if (urls.length) servers.push({ urls, username: process.env.SPEAKING_TURN_USERNAME, credential: process.env.SPEAKING_TURN_CREDENTIAL })
  const keyId = process.env.CLOUDFLARE_TURN_KEY_ID
  const token = process.env.CLOUDFLARE_TURN_API_TOKEN
  if (keyId && token) {
    try {
      const res = await $fetch<{ iceServers: Ice | Ice[] }>(`https://rtc.live.cloudflare.com/v1/turn/keys/${keyId}/credentials/generate-ice-servers`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: { ttl: 4 * 3600 }, timeout: 5000
      })
      servers.push(...([] as Ice[]).concat(res.iceServers))
    } catch (e) {
      console.warn('[speaking] TURN credentials unavailable:', (e as Error).message)
    }
  }
  return { iceServers: servers }
})
