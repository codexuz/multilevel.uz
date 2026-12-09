import type { FirebaseApp } from 'firebase/app'

interface FcmClientConfig {
  apiKey: string
  authDomain: string
  projectId: string
  messagingSenderId: string
  appId: string
  vapidKey: string
}

export type FcmEnableResult
  = | { ok: true, token: string }
    | { ok: false, reason: 'unsupported' | 'insecure' | 'not_configured' | 'denied' | 'no_token' | 'error', detail?: string }

let configPromise: Promise<FcmClientConfig | null> | null = null
let appPromise: Promise<FirebaseApp | null> | null = null
let foregroundBound = false

/**
 * The Web Push (VAPID) public key, cleaned of stray quotes and spaces; null unless it is a real one:
 * base64url of a 65-byte P-256 point starting with 0x04 (about 87 characters). A cut-off key or the
 * private key (43 characters) makes the browser refuse with "applicationServerKey is not valid", so
 * such a server counts as not set up.
 */
function vapidKeyOf(raw?: string) {
  const key = String(raw ?? '').trim().replace(/^['"]|['"]$/g, '')
  try {
    const bin = atob(key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (key.length % 4)) % 4))
    if (bin.length === 65 && bin.charCodeAt(0) === 4) return key
  } catch {}
  if (key) console.warn(`[fcm] NUXT_PUBLIC_FIREBASE_VAPID_KEY is not a valid Web Push public key (${key.length} characters; it should be about 87). Copy the "Key pair" from Firebase → Project settings → Cloud Messaging → Web Push certificates.`)
  return null
}

async function loadFcmConfig(): Promise<FcmClientConfig | null> {
  const pub = (useRuntimeConfig().public.firebase ?? {}) as Partial<FcmClientConfig>
  if (pub.apiKey && pub.projectId && pub.messagingSenderId && pub.appId && pub.vapidKey) {
    const vapidKey = vapidKeyOf(pub.vapidKey)
    if (!vapidKey) return null
    return {
      apiKey: pub.apiKey,
      authDomain: pub.authDomain || '',
      projectId: pub.projectId,
      messagingSenderId: pub.messagingSenderId,
      appId: pub.appId,
      vapidKey
    }
  }
  // Fallback to runtime endpoint (reads live container NUXT_PUBLIC_FIREBASE_* env vars).
  const remote = await $fetch<Partial<FcmClientConfig> & { configured?: boolean }>('/api/fcm-config').catch(() => null)
  if (remote?.apiKey && remote.projectId && remote.messagingSenderId && remote.appId && remote.vapidKey) {
    const vapidKey = vapidKeyOf(remote.vapidKey)
    if (!vapidKey) return null
    return {
      apiKey: remote.apiKey,
      authDomain: remote.authDomain || '',
      projectId: remote.projectId,
      messagingSenderId: remote.messagingSenderId,
      appId: remote.appId,
      vapidKey
    }
  }
  return null
}

async function getConfig() {
  configPromise ??= loadFcmConfig().then((cfg) => {
    if (!cfg) configPromise = null
    return cfg
  })
  return configPromise
}

async function getApp(cfg: FcmClientConfig): Promise<FirebaseApp> {
  appPromise ??= (async () => {
    const { initializeApp, getApps } = await import('firebase/app')
    return getApps()[0] ?? initializeApp({
      apiKey: cfg.apiKey,
      authDomain: cfg.authDomain,
      projectId: cfg.projectId,
      messagingSenderId: cfg.messagingSenderId,
      appId: cfg.appId
    })
  })()
  return (await appPromise)!
}

/** Registers the push service worker and waits until it is active before calling FCM getToken(). */
async function getActiveRegistration(): Promise<ServiceWorkerRegistration> {
  const reg = await navigator.serviceWorker.register('/firebase-messaging-sw.js', { scope: '/' })
  if (reg.active) return reg

  const worker = reg.installing || reg.waiting
  if (worker) {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => resolve(), 8000)
      const onChange = () => {
        if (worker.state === 'activated') {
          clearTimeout(timeout)
          worker.removeEventListener('statechange', onChange)
          resolve()
        } else if (worker.state === 'redundant') {
          clearTimeout(timeout)
          worker.removeEventListener('statechange', onChange)
          reject(new Error('Service worker became redundant'))
        }
      }
      worker.addEventListener('statechange', onChange)
    })
  }
  return navigator.serviceWorker.ready
}

/** Client-side browser native push (FCM) helper. */
export function useFcm() {
  const toast = useToast()

  async function registerToken(cfg: FcmClientConfig): Promise<FcmEnableResult> {
    const { getMessaging, getToken, isSupported, onMessage } = await import('firebase/messaging')
    if (!(await isSupported())) return { ok: false, reason: 'unsupported' }

    const app = await getApp(cfg)
    const registration = await getActiveRegistration()
    const messaging = getMessaging(app)
    const token = await getToken(messaging, {
      vapidKey: cfg.vapidKey,
      serviceWorkerRegistration: registration
    })
    if (!token) return { ok: false, reason: 'no_token' }

    await $fetch('/api/me/fcm-token', { method: 'POST', body: { token } })

    if (!foregroundBound) {
      foregroundBound = true
      onMessage(messaging, (payload) => {
        const title = payload.notification?.title || payload.data?.title
        const body = payload.notification?.body || payload.data?.body
        const url = payload.data?.url
        if (!title) return
        if (document.visibilityState === 'hidden' && Notification.permission === 'granted') {
          void registration.showNotification(title, {
            body,
            icon: '/favicon.ico',
            data: { url: url || '/' }
          })
          return
        }
        toast.add({
          title,
          description: body,
          icon: 'i-lucide-bell',
          actions: url
            ? [{ label: 'View', onClick: () => { navigateTo(url) } }]
            : undefined
        })
      })
    }

    return { ok: true, token }
  }

  /**
   * Safe for automatic login sync: refreshes token & foreground listener ONLY if the user
   * already granted Notification permission (never prompts without a user gesture).
   */
  async function syncIfGranted(): Promise<FcmEnableResult> {
    if (!import.meta.client || !('Notification' in window) || !('serviceWorker' in navigator)) {
      return { ok: false, reason: 'unsupported' }
    }
    if (!window.isSecureContext) return { ok: false, reason: 'insecure' }
    if (Notification.permission !== 'granted') return { ok: false, reason: 'denied' }
    try {
      const cfg = await getConfig()
      if (!cfg) return { ok: false, reason: 'not_configured' }
      return await registerToken(cfg)
    } catch (e: any) {
      return { ok: false, reason: 'error', detail: e?.message }
    }
  }

  /** Call directly from a user click/tap gesture (Settings or Onboarding) to request permission and register push. */
  async function enable(): Promise<FcmEnableResult> {
    if (!import.meta.client || !('Notification' in window) || !('serviceWorker' in navigator)) {
      return { ok: false, reason: 'unsupported' }
    }
    if (!window.isSecureContext) return { ok: false, reason: 'insecure' }
    try {
      const cfg = await getConfig()
      if (!cfg) return { ok: false, reason: 'not_configured' }

      const permission = Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission()
      if (permission !== 'granted') return { ok: false, reason: 'denied' }

      return await registerToken(cfg)
    } catch (e: any) {
      return { ok: false, reason: 'error', detail: e?.message }
    }
  }

  /** Unregisters the FCM token on this device and removes it from the current session. */
  async function disable(): Promise<void> {
    if (!import.meta.client) return
    try {
      const cfg = await getConfig()
      if (cfg) {
        const { deleteToken, getMessaging, isSupported } = await import('firebase/messaging')
        if (await isSupported()) {
          const app = await getApp(cfg)
          await deleteToken(getMessaging(app)).catch(() => {})
        }
      }
    } catch {}
    await $fetch('/api/me/fcm-token', { method: 'DELETE' }).catch(() => {})
  }

  return { enable, disable, syncIfGranted, getConfig }
}
