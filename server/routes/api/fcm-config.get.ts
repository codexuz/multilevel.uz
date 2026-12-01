// Public Firebase web config (reads live container env vars first, falling back to runtimeConfig).
export default defineEventHandler(() => {
  const cfg = (useRuntimeConfig().public.firebase ?? {}) as Record<string, string | undefined>
  const apiKey = process.env.NUXT_PUBLIC_FIREBASE_API_KEY || cfg.apiKey || ''
  const authDomain = process.env.NUXT_PUBLIC_FIREBASE_AUTH_DOMAIN || cfg.authDomain || ''
  const projectId = process.env.NUXT_PUBLIC_FIREBASE_PROJECT_ID || cfg.projectId || ''
  const messagingSenderId = process.env.NUXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || cfg.messagingSenderId || ''
  const appId = process.env.NUXT_PUBLIC_FIREBASE_APP_ID || cfg.appId || ''
  const vapidKey = process.env.NUXT_PUBLIC_FIREBASE_VAPID_KEY || cfg.vapidKey || ''
  const configured = !!(apiKey && projectId && messagingSenderId && appId && vapidKey)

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
