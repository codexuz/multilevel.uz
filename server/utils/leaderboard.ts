import { sql } from 'drizzle-orm'
import { publicName } from '../../shared/utils/public-name'

/**
 * The app-wide XP leaderboard: every student by the XP they earned this week (from Monday, Tashkent)
 * or in all. Others are shown by first name and the initial of the last ("Aziz K.") and their
 * picture, never an email or a Telegram handle.
 */
export type BoardPeriod = 'week' | 'all'
export const BOARD_SIZE = 50

/** A row of the board; `move` is how many places up (+) or down (-) since the end of yesterday, null when new today. */
export interface BoardRow { id: string, name: string, avatarUrl: string | null, xp: number, move: number | null }

const sinceOf = (period: BoardPeriod) => (period === 'week' ? tashkentWeekStart() : null)
const sinceSql = (since: Date | null) => (since ? sql`and x.created_at >= ${since.toISOString()}` : sql``)

/** The board's totals up to a moment (null: up to now), ranked the same way as the board. */
const boardSql = (period: BoardPeriod, until: Date | null) => sql`
  select x.user_id, sum(x.amount)::int as xp, min(x.created_at) as first
  from xp_events x join users u on u.id = x.user_id
  where u.role = 'student' ${sinceSql(sinceOf(period))} ${until ? sql`and x.created_at < ${until.toISOString()}` : sql``}
  group by x.user_id
  having sum(x.amount) > 0`

/** The top of the board, with each place's move since yesterday; cached for a minute, as everyone reads the same one. */
export const topOfBoard = defineCachedFunction(async (period: BoardPeriod): Promise<BoardRow[]> => {
  const rows = await useDb().execute(sql`
    with now_b as (${boardSql(period, null)}),
         prev_b as (${boardSql(period, tashkentDayStart())}),
         prev_r as (select user_id, row_number() over (order by xp desc, first asc)::int as r from prev_b)
    select u.id, u.name, u.avatar_url as "avatarUrl", n.xp, p.r as prev
    from now_b n join users u on u.id = n.user_id left join prev_r p on p.user_id = n.user_id
    order by n.xp desc, n.first asc
    limit ${BOARD_SIZE}`)
  return ([...rows] as unknown as { id: string, name: string | null, avatarUrl: string | null, xp: number, prev: number | null }[])
    .map((r, i) => ({ id: r.id, name: publicName(r.name) ?? '', avatarUrl: r.avatarUrl, xp: Number(r.xp), move: r.prev == null ? null : Number(r.prev) - (i + 1) }))
}, { maxAge: 60, name: 'xp-board-v2', getKey: (period: BoardPeriod) => period })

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
           (select max(xp) from board where user_id <> ${userId} and xp <= coalesce((select xp from board where user_id = ${userId}), 0)) as below,
           (select r from (select user_id, row_number() over (order by xp desc, first asc)::int as r from (${boardSql(period, tashkentDayStart())}) p) pr where user_id = ${userId}) as prev`)] as unknown as { xp: number | null, players: number, ahead: number, above: number | null, below: number | null, prev: number | null }[]
  const xp = row?.xp == null ? 0 : Number(row.xp)
  return {
    xp,
    rank: xp > 0 ? Number(row!.ahead) + 1 : null,
    players: Number(row?.players ?? 0),
    /** XP to pass the next player up (null at the top). */
    toNext: row?.above == null ? null : Number(row.above) - xp + 1,
    /** How far ahead of the next player down I am (null with no one below). */
    lead: xp > 0 && row?.below != null ? xp - Number(row.below) : null,
    /** Places up (+) or down (-) since the end of yesterday; null when I had none then. */
    move: xp > 0 && row?.prev != null ? Number(row.prev) - (Number(row.ahead) + 1) : null
  }
}
