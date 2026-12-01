import { and, inArray, isNull, isNotNull, eq } from 'drizzle-orm'
import { sessions } from '../database/schema'

let _app: import('firebase-admin/app').App | null = null
let _initTried = false

const siteUrl = () => String(useRuntimeConfig().public.siteUrl || 'https://mockmee.uz').replace(/\/$/, '')

async function getMessaging() {
  if (!_initTried) {
    _initTried = true
    const cfg = useRuntimeConfig()
    const projectId = process.env.FIREBASE_PROJECT_ID || cfg.firebaseProjectId
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL || cfg.firebaseClientEmail
    const privateKey = ((process.env.FIREBASE_PRIVATE_KEY || cfg.firebasePrivateKey) as string | undefined)?.replace(/\\n/g, '\n')
    if (projectId && clientEmail && privateKey) {
      const { initializeApp, getApps, cert } = await import('firebase-admin/app')
      _app = getApps()[0] ?? initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) })
    } else {
      console.warn('[push] Firebase Admin credentials not configured (FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY).')
    }
  }
  if (!_app) return null
  const { getMessaging } = await import('firebase-admin/messaging')
  return getMessaging(_app)
}

export interface PushPayload {
  title: string
  body: string
  data?: Record<string, string>
}

export interface PushResult {
  configured: boolean
  tokens: number
  sent: number
  failed: number
}

/**
 * Send a web push to every non-revoked device session belonging to the given users.
 * Prunes tokens that FCM reports as unregistered.
 */
export async function sendPush(userIds: string[], payload: PushPayload): Promise<PushResult> {
  if (!userIds.length) return { configured: true, tokens: 0, sent: 0, failed: 0 }
  const messaging = await getMessaging()
  if (!messaging) return { configured: false, tokens: 0, sent: 0, failed: 0 }

  const db = useDb()
  const rows = await db.select({ token: sessions.fcmToken }).from(sessions)
    .where(and(
      inArray(sessions.userId, userIds),
      isNull(sessions.revokedAt),
      isNotNull(sessions.fcmToken)
    ))
  const tokens = [...new Set(rows.map(r => r.token!).filter(Boolean))]
  if (!tokens.length) return { configured: true, tokens: 0, sent: 0, failed: 0 }

  const rawUrl = payload.data?.url || '/'
  const link = rawUrl.startsWith('http') ? rawUrl : `${siteUrl()}${rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`}`

  const res = await messaging.sendEachForMulticast({
    tokens,
    notification: { title: payload.title, body: payload.body },
    data: {
      title: payload.title,
      body: payload.body,
      ...(payload.data ?? {}),
      url: rawUrl
    },
    webpush: {
      headers: { Urgency: 'high' },
      notification: {
        title: payload.title,
        body: payload.body,
        icon: '/favicon.ico'
      },
      fcmOptions: { link }
    }
  })

  // Prune tokens FCM rejected as no longer valid and log unexpected errors.
  const dead: string[] = []
  res.responses.forEach((r, i) => {
    if (r.success) return
    const code = r.error?.code
    if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
      dead.push(tokens[i]!)
    } else {
      console.warn('[push] FCM delivery error:', code, r.error?.message)
    }
  })
  if (dead.length) {
    await Promise.all(dead.map(t =>
      db.update(sessions).set({ fcmToken: null }).where(eq(sessions.fcmToken, t))
    ))
  }

  return {
    configured: true,
    tokens: tokens.length,
    sent: res.successCount,
    failed: res.failureCount
  }
}
