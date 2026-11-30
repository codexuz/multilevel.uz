import { count, inArray, isNotNull } from 'drizzle-orm'
import { parts, speakingParts, tests, users, writingTasks } from '../../../database/schema'

// The teachers who made their own tests or library items, with how many of each, for the admin's
// "Teacher" filter in the builder (most tests first).
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const db = useDb()
  const tally = (table: typeof tests | typeof parts | typeof writingTasks | typeof speakingParts) =>
    db.select({ id: table.teacherId, n: count() }).from(table).where(isNotNull(table.teacherId)).groupBy(table.teacherId)
  const [t, p, w, s] = await Promise.all([tally(tests), tally(parts), tally(writingTasks), tally(speakingParts)])
  const ids = [...new Set([...t, ...p, ...w, ...s].map(r => r.id).filter((x): x is string => !!x))]
  if (!ids.length) return []
  const people = await db.select({ id: users.id, name: users.name, telegramUsername: users.telegramUsername, email: users.email }).from(users).where(inArray(users.id, ids))
  const n = (rows: { id: string | null, n: number }[], id: string) => rows.find(r => r.id === id)?.n ?? 0
  return people
    .map(u => ({
      id: u.id,
      name: u.name || (u.telegramUsername ? `@${u.telegramUsername}` : u.email) || 'Teacher',
      tests: n(t, u.id),
      items: n(p, u.id) + n(w, u.id) + n(s, u.id)
    }))
    .sort((a, b) => b.tests - a.tests || b.items - a.items || a.name.localeCompare(b.name))
})
