import { sql } from 'drizzle-orm'
import { publicName } from '../../shared/utils/public-name'

/**
 * The app-wide XP leaderboard: every student by the XP they earned this week (from Monday, Tashkent)
 * or in all. Others are shown by first name and the initial of the last ("Aziz K.") and their
 * picture, never an email or a Telegram handle.
 */
export type BoardPeriod = 'week' | 'all'
export const BOARD_SIZE = 50

export interface BoardRow { id: string, name: string, avatarUrl: string | null, xp: number }

const sinceOf = (period: BoardPeriod) => (period === 'week' ? tashkentWeekStart() : null)
const sinceSql = (since: Date | null) => (since ? sql`and x.created_at >= ${since.toISOString()}` : sql``)

/** The top of the board; cached for a minute, as everyone reads the same one. */
export const topOfBoard = defineCachedFunction(async (period: BoardPeriod): Promise<BoardRow[]> => {
  const rows = await useDb().execute(sql`
    select u.id, u.name, u.avatar_url as "avatarUrl", sum(x.amount)::int as xp
    from xp_events x join users u on u.id = x.user_id
    where u.role = 'student' ${sinceSql(sinceOf(period))}
    group by u.id
    having sum(x.amount) > 0
    order by xp desc, min(x.created_at) asc
    limit ${BOARD_SIZE}`)
  return ([...rows] as unknown as { id: string, name: string | null, avatarUrl: string | null, xp: number }[])
    .map(r => ({ id: r.id, name: publicName(r.name) ?? '', avatarUrl: r.avatarUrl, xp: Number(r.xp) }))
}, { maxAge: 60, name: 'xp-board', getKey: (period: BoardPeriod) => period })

/** Where I stand: my XP for the period and my place (null while I have none). */
export async function myPlace(userId: string, period: BoardPeriod) {
  const since = sinceSql(sinceOf(period))
  const [row] = [...await useDb().execute(sql`
    with board as (
      select x.user_id, sum(x.amount)::int as xp
      from xp_events x join users u on u.id = x.user_id
      where u.role = 'student' ${since}
      group by x.user_id
      having sum(x.amount) > 0
    )
    select (select xp from board where user_id = ${userId}) as xp,
           (select count(*)::int from board) as players,
           (select count(*)::int from board where xp > coalesce((select xp from board where user_id = ${userId}), 0)) as ahead,
           (select min(xp) from board where xp > coalesce((select xp from board where user_id = ${userId}), 0)) as above,
           (select max(xp) from board where user_id <> ${userId} and xp <= coalesce((select xp from board where user_id = ${userId}), 0)) as below`)] as unknown as { xp: number | null, players: number, ahead: number, above: number | null, below: number | null }[]
  const xp = row?.xp == null ? 0 : Number(row.xp)
  return {
    xp,
    rank: xp > 0 ? Number(row!.ahead) + 1 : null,
    players: Number(row?.players ?? 0),
    /** XP to pass the next player up (null at the top). */
    toNext: row?.above == null ? null : Number(row.above) - xp + 1,
    /** How far ahead of the next player down I am (null with no one below). */
    lead: xp > 0 && row?.below != null ? xp - Number(row.below) : null
  }
}
