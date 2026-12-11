import { sql } from 'drizzle-orm'
import { usageFeatureOf } from '../../shared/utils/usage'

/** Which users the Usage report counts: students, teachers, or both (admins never). */
export function usageRoleFilter(role: 'student' | 'teacher' | 'all') {
  if (role === 'student') return sql`u.role = 'student'`
  if (role === 'teacher') return sql`u.role in ('teacher', 'center_owner')`
  return sql`u.role <> 'admin'`
}

export interface UsageRow { userId: string, path: string, seconds: number, views: number }

/**
 * Time per user and page, summed into features and pages (each with how many people used it) and
 * people (with the feature they spent most time in), each list longest first.
 */
export function summarizeUsage(rows: UsageRow[]) {
  const feats = new Map<string, { seconds: number, views: number, users: Set<string> }>()
  const pages = new Map<string, { seconds: number, views: number, users: Set<string> }>()
  const people = new Map<string, { seconds: number, views: number, byFeature: Map<string, number> }>()
  for (const r of rows) {
    const key = usageFeatureOf(r.path)
    const fe = feats.get(key) ?? { seconds: 0, views: 0, users: new Set<string>() }
    fe.seconds += r.seconds
    fe.views += r.views
    if (r.seconds > 0 || r.views > 0) fe.users.add(r.userId)
    feats.set(key, fe)
    const pg = pages.get(r.path) ?? { seconds: 0, views: 0, users: new Set<string>() }
    pg.seconds += r.seconds
    pg.views += r.views
    if (r.seconds > 0 || r.views > 0) pg.users.add(r.userId)
    pages.set(r.path, pg)
    const pe = people.get(r.userId) ?? { seconds: 0, views: 0, byFeature: new Map<string, number>() }
    pe.seconds += r.seconds
    pe.views += r.views
    pe.byFeature.set(key, (pe.byFeature.get(key) ?? 0) + r.seconds)
    people.set(r.userId, pe)
  }
  return {
    features: [...feats].map(([key, v]) => ({ key, seconds: v.seconds, views: v.views, users: v.users.size }))
      .sort((a, b) => b.seconds - a.seconds || b.users - a.users),
    pages: [...pages].map(([path, v]) => ({ path, feature: usageFeatureOf(path), seconds: v.seconds, views: v.views, users: v.users.size }))
      .sort((a, b) => b.seconds - a.seconds || b.views - a.views),
    people: [...people].filter(([, v]) => v.seconds > 0)
      .map(([userId, v]) => ({ userId, seconds: v.seconds, views: v.views, topFeature: [...v.byFeature].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'other' }))
      .sort((a, b) => b.seconds - a.seconds)
  }
}
