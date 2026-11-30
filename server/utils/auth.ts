import type { H3Event } from 'h3'
import { eq, sql } from 'drizzle-orm'
import { ACCESS_COOKIE, verifyAccessToken } from './jwt'
import { revokedTokens, users } from '../database/schema'

export interface AuthUser { id: string, role: string }

function readAccessToken(event: H3Event): string | null {
  const cookie = getCookie(event, ACCESS_COOKIE)
  if (cookie) return cookie
  const header = getRequestHeader(event, 'authorization')
  if (header?.startsWith('Bearer ')) return header.slice(7)
  return null
}

/** Verify the access token, ensure it isn't blacklisted, and return the user with their live DB role. */
export async function requireUser(event: H3Event): Promise<AuthUser> {
  const cached = event.context._authUser as AuthUser | undefined
  if (cached) return cached

  const token = readAccessToken(event)
  if (!token) throw createError({ statusCode: 401, message: 'Unauthorized' })

  let claims
  try {
    claims = await verifyAccessToken(token)
  } catch {
    throw createError({ statusCode: 401, message: 'Invalid or expired token' })
  }

  // Single indexed round-trip: fetch live account status/role by PK and check token blacklist by PK.
  const db = useDb()
  const [row] = await db
    .select({
      banned: users.banned,
      role: users.role,
      revoked: sql<boolean>`exists (select 1 from ${revokedTokens} where ${revokedTokens.jti} = ${claims.jti})`
    })
    .from(users)
    .where(eq(users.id, claims.sub))
    .limit(1)

  if (!row) throw createError({ statusCode: 401, message: 'This account no longer exists' })
  if (row.revoked) throw createError({ statusCode: 401, message: 'Token revoked' })
  if (row.banned) throw createError({ statusCode: 403, message: 'Account banned' })

  const user: AuthUser = { id: claims.sub, role: row.role }
  event.context._authUser = user
  return user
}

export async function requireStaff(event: H3Event): Promise<AuthUser> {
  const user = await requireUser(event)
  if (user.role !== 'admin') {
    throw createError({ statusCode: 403, message: 'Forbidden' })
  }
  return user
}

export async function requireAdmin(event: H3Event): Promise<AuthUser> {
  const user = await requireUser(event)
  if (user.role !== 'admin') throw createError({ statusCode: 403, message: 'Forbidden' })
  return user
}

/**
 * A teacher (or an admin): the Teacher panel's data. Uses the live role loaded by requireUser,
 * so an account that just became a teacher is recognized even while its access token still says student.
 */
export async function requireTeacher(event: H3Event): Promise<AuthUser> {
  const user = await requireUser(event)
  if (areaOf(user.role) === 'student') throw createError({ statusCode: 403, message: 'This is for teachers' })
  return user
}

/** The signed-in user, or null for a guest (open pages: a guest's answers are checked, not saved). */
export async function optionalUser(event: H3Event): Promise<AuthUser | null> {
  if (!readAccessToken(event)) return null
  try {
    return await requireUser(event)
  } catch {
    return null
  }
}
