import { createPrivateKey } from 'node:crypto'
import { and, inArray, isNull, isNotNull, eq } from 'drizzle-orm'
import { sessions } from '../database/schema'

let _app: import('firebase-admin/app').App | null = null
/** Why push cannot be sent (a missing or unreadable setting), for the Settings test and the log. */
let _problem: string | null = null
/** The settings the last attempt used: a failed attempt is not repeated until they change. */
let _tried = ''

const siteUrl = () => String(useRuntimeConfig().public.siteUrl || 'https://mockmee.uz').replace(/\/$/, '')

/** A value as pasted into .env or a panel: spaces and wrapping quotes removed. */
const clean = (v: unknown) => String(v ?? '').trim().replace(/^(['"])([\s\S]*)\1$/, '$2').trim()

/**
 * The private key as PEM, whatever happened to it on the way: \n written as text, line breaks lost
 * or turned into spaces, Windows line ends. Null when it is not a key at all.
 */
export function pemOf(raw: string) {
  const text = raw.replace(/\\r/g, '').replace(/\\n/g, '\n').replace(/\r/g, '')
  const m = text.match(/-----BEGIN ([A-Z ]*PRIVATE KEY)-----([\s\S]*?)-----END \1-----/)
  if (!m) return null
  const body = m[2]!.replace(/\s+/g, '')
  if (!body) return null
  return `-----BEGIN ${m[1]}-----\n${body.match(/.{1,64}/g)!.join('\n')}\n-----END ${m[1]}-----\n`
}

/**
 * Firebase Admin credentials: FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY,
 * or FIREBASE_SERVICE_ACCOUNT holding the whole service-account JSON file (as it is, or base64).
 */
function credentials(): { projectId: string, clientEmail: string, privateKey: string } | { problem: string } {
  const cfg = useRuntimeConfig()
  let projectId = clean(process.env.FIREBASE_PROJECT_ID || cfg.firebaseProjectId)
  let clientEmail = clean(process.env.FIREBASE_CLIENT_EMAIL || cfg.firebaseClientEmail)
  let key = clean(process.env.FIREBASE_PRIVATE_KEY || cfg.firebasePrivateKey)
  const account = clean(process.env.FIREBASE_SERVICE_ACCOUNT)
  if (account) {
    try {
      const j = JSON.parse(account.startsWith('{') ? account : Buffer.from(account, 'base64').toString('utf8'))
      projectId ||= clean(j.project_id)
      clientEmail ||= clean(j.client_email)
      key ||= String(j.private_key ?? '')
    } catch {
      return { problem: 'FIREBASE_SERVICE_ACCOUNT is not the service-account JSON file (as it is, or base64).' }
    }
  }
  const missing = [!projectId && 'FIREBASE_PROJECT_ID', !clientEmail && 'FIREBASE_CLIENT_EMAIL', !key && 'FIREBASE_PRIVATE_KEY'].filter(Boolean)
  if (missing.length) return { problem: `Not set on the server: ${missing.join(', ')}.` }
  if (!clientEmail.includes('@')) return { problem: 'FIREBASE_CLIENT_EMAIL should look like firebase-adminsdk-…@your-project.iam.gserviceaccount.com.' }
  const privateKey = pemOf(key)
  if (!privateKey) {
    return {
      problem: /BEGIN [A-Z ]*PRIVATE KEY/.test(key)
        ? 'FIREBASE_PRIVATE_KEY arrived cut off (only its first line?). Put it on one line with \\n between the lines, as in the JSON file, or use FIREBASE_SERVICE_ACCOUNT.'
        : 'FIREBASE_PRIVATE_KEY is not a private key: it should start with -----BEGIN PRIVATE KEY-----.'
    }
  }
  try {
    createPrivateKey(privateKey)
  } catch (e) {
    return { problem: `FIREBASE_PRIVATE_KEY cannot be read (${(e as Error).message}). Copy private_key from the service-account JSON file again.` }
  }
  return { projectId, clientEmail, privateKey }
}

async function getMessaging() {
  if (!_app) {
    const c = credentials()
    const tried = JSON.stringify(c)
    if (tried !== _tried) {
      _tried = tried
      _problem = null
      if ('problem' in c) {
        _problem = c.problem
      } else {
        try {
          const { initializeApp, getApps, cert } = await import('firebase-admin/app')
          _app = getApps()[0] ?? initializeApp({ credential: cert(c) })
        } catch (e) {
          _problem = `Firebase Admin did not start: ${(e as Error).message}`
        }
      }
      if (_problem) console.warn(`[push] ${_problem}`)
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
  /** When not configured: what is missing or wrong. */
  problem?: string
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
  if (!messaging) return { configured: false, problem: _problem ?? undefined, tokens: 0, sent: 0, failed: 0 }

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
