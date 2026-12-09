let warned = false

// Public Firebase web config (reads live container env vars first, falling back to runtimeConfig).
export default defineEventHandler(() => {
  const cfg = (useRuntimeConfig().public.firebase ?? {}) as Record<string, string | undefined>
  const apiKey = process.env.NUXT_PUBLIC_FIREBASE_API_KEY || cfg.apiKey || ''
  const authDomain = process.env.NUXT_PUBLIC_FIREBASE_AUTH_DOMAIN || cfg.authDomain || ''
  const projectId = process.env.NUXT_PUBLIC_FIREBASE_PROJECT_ID || cfg.projectId || ''
  const messagingSenderId = process.env.NUXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || cfg.messagingSenderId || ''
  const appId = process.env.NUXT_PUBLIC_FIREBASE_APP_ID || cfg.appId || ''
  const vapidKey = (process.env.NUXT_PUBLIC_FIREBASE_VAPID_KEY || cfg.vapidKey || '').trim().replace(/^['"]|['"]$/g, '')
  // The Web Push public key is 65 bytes (about 87 characters, starting "B"); a cut-off key or the
  // private key (43 characters) makes browsers refuse to subscribe.
  const keyOk = Buffer.from(vapidKey, 'base64url').length === 65
  if (vapidKey && !keyOk && !warned) {
    warned = true
    console.warn(`[fcm] NUXT_PUBLIC_FIREBASE_VAPID_KEY is not a valid Web Push public key (${vapidKey.length} characters; it should be about 87). Copy the "Key pair" from Firebase → Project settings → Cloud Messaging → Web Push certificates.`)
  }
  const configured = !!(apiKey && projectId && messagingSenderId && appId && vapidKey && keyOk)

  return {
    apiKey,
    authDomain,
    projectId,
    messagingSenderId,
    appId,
    vapidKey,
    configured
  }
})
