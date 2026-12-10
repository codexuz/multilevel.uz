import { randomBytes } from 'node:crypto'
import { and, desc, eq, gte, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm'
import {
  speakingBlocks, speakingDailyEntries, speakingFeedback, speakingReports, speakingRoomMembers, speakingRooms,
  speakingTopics, users, xpEvents
} from '../database/schema'
import { connectedIn, kickFromRoom, lobbyChanged, onlineCount, setLobbyBuilder, toRoom } from './speaking-hub'
import { ARENA_LEVELS, MATCH_TOPICS, type MatchTopic, type RoomTalk, nextSpeaker, arenaName, REPORT_REASONS, SPEAKING_XP, FEEDBACK_XP_PER_DAY, MIN_ACTIVE_SECONDS, ROOMS_PER_HOUR, REPORTS_PER_DAY, FEEDBACK_MAX } from '../../shared/utils/speaking-arena'

/**
 * Live Speaking: students talk to each other with no teacher in the room. This file keeps the rooms
 * (who is in, the topic card, whose turn, the time), the rules that keep it safe (guidelines, blocks,
 * reports, bans) and what it pays (XP). Quick Match is in speaking-match.ts, the Daily Topic in
 * speaking-daily.ts. Voice goes browser to browser; the server only passes their WebRTC messages on.
 */

type Room = typeof speakingRooms.$inferSelect
type Db = ReturnType<typeof useDb>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

const fail = (statusCode: number, message: string, data?: Record<string, unknown>) => createError({ statusCode, message, data })

// ---------- Who may take part ----------

export interface ArenaUser {
  id: string
  name: string | null
  level: string
  guidelinesAt: Date | null
  bannedUntil: Date | null
}

/** The student's level for Live Speaking (their placement level, A1 counted as A2). */
export const arenaLevel = (level?: string | null) => (ARENA_LEVELS as readonly string[]).includes(level ?? '') ? level! : level === 'A1' ? 'A2' : level === 'C2' ? 'C1' : 'B1'

export async function arenaUser(userId: string): Promise<ArenaUser> {
  const [u] = await useDb().select({
    id: users.id, name: users.name, level: users.currentLevel,
    guidelinesAt: users.speakingGuidelinesAt, bannedUntil: users.speakingBannedUntil
  }).from(users).where(eq(users.id, userId)).limit(1)
  if (!u) throw fail(404, 'User not found')
  return { ...u, level: arenaLevel(u.level) }
}

/** May talk: has accepted the guidelines and is not banned from Live Speaking. */
export async function requireSpeaker(userId: string) {
  const u = await arenaUser(userId)
  if (u.bannedUntil && u.bannedUntil > new Date()) throw fail(403, 'You cannot use Live Speaking for now', { code: 'BANNED', until: u.bannedUntil.toISOString() })
  if (!u.guidelinesAt) throw fail(409, 'Please accept the community guidelines first', { code: 'GUIDELINES' })
  return u
}

/** Everyone the student blocked, and everyone who blocked them. */
export async function blockedBetween(userId: string, db: Db | Tx = useDb()): Promise<Set<string>> {
  const rows = await db.select({ a: speakingBlocks.blockerId, b: speakingBlocks.blockedId }).from(speakingBlocks)
    .where(or(eq(speakingBlocks.blockerId, userId), eq(speakingBlocks.blockedId, userId)))
  return new Set(rows.map(r => (r.a === userId ? r.b : r.a)))
}

// ---------- Moderation of what students write ----------

const ROUGH = /\b(fuck\w*|shit\w*|bitch\w*|bastard\w*|asshole\w*|dick\w*|cunt\w*|whore\w*|slut\w*|retard\w*|idiot\w*|stupid|nigg\w*|faggot\w*|kill yourself|kys)\b/i

/**
 * Whether a short note another student will read is fine to show: OpenAI's moderation when AI is set
 * up, and a list of rude words always.
 */
export async function textIsKind(text: string): Promise<boolean> {
  if (!text.trim()) return true
  if (ROUGH.test(text)) return false
  if (!aiEnabled()) return true
  try {
    const res = await openaiClient().moderations.create({ model: 'omni-moderation-latest', input: text }, { timeout: 4000, maxRetries: 0 })
    return !res.results?.[0]?.flagged
  } catch (e) {
    console.warn('[speaking] moderation unavailable:', (e as Error).message)
    return true
  }
}

export async function cleanNote(text: unknown, max = FEEDBACK_MAX): Promise<string | null> {
  const t = typeof text === 'string' ? text.trim().slice(0, max) : ''
  if (!t) return null
  if (!(await textIsKind(t))) throw fail(400, 'Please keep it kind and helpful', { code: 'UNKIND' })
  return t
}

// ---------- Rooms ----------

const ACTIVE_STATUSES = ['OPEN', 'ACTIVE']
const inviteCode = () => randomBytes(6).toString('base64url')

export interface RoomMemberView {
  id: string
  name: string
  initials: string
  level: string
  role: string
  /** In the room now (has not left). */
  inRoom: boolean
  /** Has the room open (their page is connected). */
  present: boolean
  activeSeconds: number
}

export interface RoomView {
  id: string
  kind: string
  title: string
  category: string
  level: string
  format: string
  maxMembers: number
  durationMinutes: number
  turnSeconds: number
  isPrivate: boolean
  inviteCode: string | null
  status: string
  locked: boolean
  startedAt: string | null
  endsAt: string | null
  endedAt: string | null
  hostId: string | null
  topic: { title: string, prompt: string, followUps: string[], words: string[], imageUrl: string | null } | null
  talk: RoomTalk
  members: RoomMemberView[]
  now: string
}

const initialsOf = (name: string) => name.split(/\s+/).map(p => p[0]).filter(Boolean).join('').slice(0, 2).toUpperCase() || 'S'

export async function roomView(roomId: string, viewerId?: string): Promise<RoomView | null> {
  const db = useDb()
  const [room] = await db.select().from(speakingRooms).where(eq(speakingRooms.id, roomId)).limit(1)
  if (!room) return null
  const [topic] = room.topicId ? await db.select().from(speakingTopics).where(eq(speakingTopics.id, room.topicId)).limit(1) : []
  const rows = await db.select({
    userId: speakingRoomMembers.userId, role: speakingRoomMembers.role, leftAt: speakingRoomMembers.leftAt,
    activeSeconds: speakingRoomMembers.activeSeconds, removed: speakingRoomMembers.removed, joinedAt: speakingRoomMembers.joinedAt,
    name: users.name, level: users.currentLevel
  }).from(speakingRoomMembers).innerJoin(users, eq(users.id, speakingRoomMembers.userId))
    .where(eq(speakingRoomMembers.roomId, roomId)).orderBy(speakingRoomMembers.joinedAt)
  const present = connectedIn(roomId)
  const members = rows.filter(r => !r.removed).map((r) => {
    const name = arenaName(r.name)
    return { id: r.userId, name, initials: initialsOf(name), level: arenaLevel(r.level), role: r.role, inRoom: !r.leftAt, present: !r.leftAt && present.has(r.userId), activeSeconds: r.activeSeconds }
  })
  const host = rows.find(r => r.role === 'HOST' && !r.leftAt && !r.removed)
  const isMember = !!viewerId && rows.some(r => r.userId === viewerId && !r.removed)
  return {
    id: room.id, kind: room.kind, title: room.title, category: room.category, level: room.level, format: room.format,
    maxMembers: room.maxMembers, durationMinutes: room.durationMinutes, turnSeconds: room.turnSeconds,
    isPrivate: room.isPrivate, inviteCode: isMember ? room.inviteCode : null, status: room.status, locked: room.locked,
    startedAt: room.startedAt?.toISOString() ?? null, endsAt: room.endsAt?.toISOString() ?? null, endedAt: room.endedAt?.toISOString() ?? null,
    hostId: host?.userId ?? null,
    topic: topic ? { title: topic.title, prompt: topic.prompt, followUps: topic.followUps, words: topic.words, imageUrl: topic.imageUrl } : null,
    talk: room.state as RoomTalk,
    members,
    now: new Date().toISOString()
  }
}

/** Tells everyone in the room how it stands now. */
export async function broadcastRoom(roomId: string) {
  const view = await roomView(roomId)
  if (view) toRoom(roomId, { type: 'room', room: { ...view, inviteCode: null } })
  lobbyChanged()
}

/** The rooms the lobby lists: public, waiting or going on, with room left. */
export async function liveRooms() {
  const db = useDb()
  const rooms = await db.select({
    id: speakingRooms.id, title: speakingRooms.title, category: speakingRooms.category, level: speakingRooms.level,
    format: speakingRooms.format, maxMembers: speakingRooms.maxMembers, durationMinutes: speakingRooms.durationMinutes,
    status: speakingRooms.status, locked: speakingRooms.locked, endsAt: speakingRooms.endsAt, createdAt: speakingRooms.createdAt,
    topicTitle: speakingTopics.title,
    count: sql<number>`(select count(*)::int from speaking_room_members m where m.room_id = ${speakingRooms.id} and m.left_at is null and not m.removed)`
  }).from(speakingRooms).leftJoin(speakingTopics, eq(speakingTopics.id, speakingRooms.topicId))
    .where(and(eq(speakingRooms.kind, 'ROOM'), eq(speakingRooms.isPrivate, false), inArray(speakingRooms.status, ACTIVE_STATUSES)))
    .orderBy(desc(speakingRooms.createdAt)).limit(40)
  return rooms.filter(r => r.count > 0).map(r => ({ ...r, endsAt: r.endsAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString() }))
}

setLobbyBuilder(async () => ({ type: 'lobby', online: onlineCount(), rooms: await liveRooms() }))

/** The room the student is in now, if any. */
export async function myRoomNow(userId: string) {
  const [row] = await useDb().select({ id: speakingRooms.id, title: speakingRooms.title, kind: speakingRooms.kind, status: speakingRooms.status })
    .from(speakingRoomMembers).innerJoin(speakingRooms, eq(speakingRooms.id, speakingRoomMembers.roomId))
    .where(and(eq(speakingRoomMembers.userId, userId), isNull(speakingRoomMembers.leftAt), eq(speakingRoomMembers.removed, false), inArray(speakingRooms.status, ACTIVE_STATUSES)))
    .orderBy(desc(speakingRoomMembers.joinedAt)).limit(1)
  return row ?? null
}

export interface NewRoom {
  title?: string
  category: string
  level: string
  maxMembers: number
  durationMinutes: number
  format: 'FREE' | 'TURNS'
  turnSeconds: number
  isPrivate: boolean
  topicId?: string | null
}

export async function createRoom(userId: string, input: NewRoom) {
  const me = await requireSpeaker(userId)
  const db = useDb()
  const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(speakingRooms)
    .where(and(eq(speakingRooms.creatorId, userId), eq(speakingRooms.kind, 'ROOM'), gte(speakingRooms.createdAt, new Date(Date.now() - 3_600_000))))
  if (n >= ROOMS_PER_HOUR) throw fail(429, 'You have opened a lot of rooms this hour. Please try again a little later.')

  let topic = null
  if (input.topicId) [topic] = await db.select().from(speakingTopics).where(and(eq(speakingTopics.id, input.topicId), eq(speakingTopics.active, true))).limit(1)
  if (!topic) topic = await pickTopic([input.category], input.level)
  const title = (await cleanNote(input.title, 60)) || topic?.title || 'Speaking room'

  await leaveAllRooms(userId)
  const [room] = await db.insert(speakingRooms).values({
    kind: 'ROOM', creatorId: userId, title, category: input.category, topicId: topic?.id ?? null, level: input.level,
    maxMembers: input.maxMembers, durationMinutes: input.durationMinutes, format: input.format, turnSeconds: input.turnSeconds,
    isPrivate: input.isPrivate, inviteCode: inviteCode(), state: {}
  }).returning()
  await db.insert(speakingRoomMembers).values({ roomId: room!.id, userId, role: 'HOST' })
  console.info(`[speaking] room ${room!.id} opened by ${me.id} (${input.category}, ${input.level}, ${input.maxMembers})`)
  lobbyChanged()
  return room!
}

/** Opens a Quick Match's room for the two (it starts at once). */
export async function createMatchRoom(tx: Tx, a: string, b: string, level: string, topicKey: string, durationMinutes: number) {
  const categories = MATCH_TOPICS[(topicKey in MATCH_TOPICS ? topicKey : 'RANDOM') as MatchTopic]
  const topic = await pickTopic(categories, level)
  const now = new Date()
  const [room] = await tx.insert(speakingRooms).values({
    kind: 'MATCH', creatorId: null, title: topic?.title ?? 'Quick Match', category: topic?.category ?? 'DISCUSSION', topicId: topic?.id ?? null,
    level, maxMembers: 2, durationMinutes, format: 'FREE', turnSeconds: 90, isPrivate: true, inviteCode: inviteCode(),
    status: 'ACTIVE', startedAt: now, endsAt: new Date(now.getTime() + durationMinutes * 60_000), state: { question: 0 }
  }).returning()
  await tx.update(speakingRoomMembers).set({ leftAt: now }).where(and(inArray(speakingRoomMembers.userId, [a, b]), isNull(speakingRoomMembers.leftAt)))
  await tx.insert(speakingRoomMembers).values([{ roomId: room!.id, userId: a, role: 'MEMBER' }, { roomId: room!.id, userId: b, role: 'MEMBER' }])
  return room!
}

/** Leaves every room the student is in (before they join or open another). */
export async function leaveAllRooms(userId: string) {
  const rows = await useDb().select({ roomId: speakingRoomMembers.roomId }).from(speakingRoomMembers)
    .where(and(eq(speakingRoomMembers.userId, userId), isNull(speakingRoomMembers.leftAt)))
  for (const r of rows) await leaveRoom(r.roomId, userId)
}

const secondsIn = (room: Pick<Room, 'startedAt'>, joinedAt: Date, until: Date) =>
  room.startedAt ? Math.max(0, Math.round((until.getTime() - Math.max(joinedAt.getTime(), room.startedAt.getTime())) / 1000)) : 0

/** Starts the talk: the clock, and in TURNS the speaking order. */
function started(room: Room, memberIds: string[], now: Date) {
  const talk: RoomTalk = { ...(room.state as RoomTalk), question: 0, hands: [] }
  if (room.format === 'TURNS') {
    talk.order = memberIds
    talk.speaker = memberIds[0] ?? null
    talk.turnEndsAt = new Date(now.getTime() + room.turnSeconds * 1000).toISOString()
  }
  return { status: 'ACTIVE', startedAt: now, endsAt: new Date(now.getTime() + room.durationMinutes * 60_000), state: talk as Record<string, unknown>, updatedAt: now }
}

export async function joinRoom(roomId: string, userId: string, code?: string | null) {
  await requireSpeaker(userId)
  const db = useDb()
  const blocked = await blockedBetween(userId)
  const current = await myRoomNow(userId)
  if (current && current.id !== roomId) await leaveRoom(current.id, userId)

  const result = await db.transaction(async (tx) => {
    const [room] = await tx.select().from(speakingRooms).where(eq(speakingRooms.id, roomId)).for('update')
    if (!room) throw fail(404, 'Room not found')
    if (!ACTIVE_STATUSES.includes(room.status) || (room.endsAt && room.endsAt <= new Date())) throw fail(410, 'This room has ended', { code: 'ENDED' })
    const members = await tx.select().from(speakingRoomMembers).where(eq(speakingRoomMembers.roomId, roomId))
    const mine = members.find(m => m.userId === userId)
    if (mine?.removed) throw fail(403, 'The host removed you from this room', { code: 'REMOVED' })
    if (mine && !mine.leftAt) return { room, changed: false }
    if (room.kind === 'MATCH' && !mine) throw fail(403, 'This is a private conversation')
    if (room.isPrivate && !mine && code !== room.inviteCode) throw fail(403, 'This room is private: you need the invite link', { code: 'PRIVATE' })
    if (room.locked && !mine) throw fail(403, 'The host has locked this room', { code: 'LOCKED' })
    const inRoom = members.filter(m => !m.leftAt && !m.removed)
    if (inRoom.some(m => blocked.has(m.userId))) throw fail(403, 'You cannot join this room', { code: 'BLOCKED' })
    if (inRoom.length >= room.maxMembers) throw fail(409, 'This room is full', { code: 'FULL' })

    const now = new Date()
    if (mine) await tx.update(speakingRoomMembers).set({ leftAt: null, joinedAt: now }).where(eq(speakingRoomMembers.id, mine.id))
    else await tx.insert(speakingRoomMembers).values({ roomId, userId, role: inRoom.length ? 'MEMBER' : 'HOST' })
    if (!inRoom.length && mine) await tx.update(speakingRoomMembers).set({ role: 'HOST' }).where(eq(speakingRoomMembers.id, mine.id))

    let next = room
    const ids = [...inRoom.map(m => m.userId), userId]
    if (room.status === 'OPEN' && ids.length >= 2) {
      ;[next] = await tx.update(speakingRooms).set(started(room, ids, now)).where(eq(speakingRooms.id, roomId)).returning() as [Room]
    } else if (room.status === 'ACTIVE' && room.format === 'TURNS') {
      const talk = { ...(room.state as RoomTalk) }
      talk.order = [...(talk.order ?? []).filter(id => id !== userId), userId]
      if (!talk.speaker) {
        talk.speaker = userId
        talk.turnEndsAt = new Date(now.getTime() + room.turnSeconds * 1000).toISOString()
      }
      ;[next] = await tx.update(speakingRooms).set({ state: talk as Record<string, unknown>, updatedAt: now }).where(eq(speakingRooms.id, roomId)).returning() as [Room]
    }
    return { room: next, changed: true }
  })
  if (result.changed) {
    scheduleRoom(result.room)
    await broadcastRoom(roomId)
  }
  return result.room
}

/**
 * A member leaves (or was gone too long): their time counts, the host's role passes on, the turn moves
 * on, and an empty room closes.
 */
export async function leaveRoom(roomId: string, userId: string) {
  const db = useDb()
  const out = await db.transaction(async (tx) => {
    const [room] = await tx.select().from(speakingRooms).where(eq(speakingRooms.id, roomId)).for('update')
    if (!room) return null
    const [mine] = await tx.select().from(speakingRoomMembers).where(and(eq(speakingRoomMembers.roomId, roomId), eq(speakingRoomMembers.userId, userId)))
    if (!mine || mine.leftAt) return null
    const now = new Date()
    const until = room.endedAt && room.endedAt < now ? room.endedAt : now
    await tx.update(speakingRoomMembers).set({
      leftAt: now, role: 'MEMBER',
      activeSeconds: mine.activeSeconds + (room.status === 'ACTIVE' ? secondsIn(room, mine.joinedAt, until) : 0)
    }).where(eq(speakingRoomMembers.id, mine.id))
    if (!ACTIVE_STATUSES.includes(room.status)) return { room, status: room.status }

    const rest = await tx.select().from(speakingRoomMembers)
      .where(and(eq(speakingRoomMembers.roomId, roomId), isNull(speakingRoomMembers.leftAt), eq(speakingRoomMembers.removed, false)))
      .orderBy(speakingRoomMembers.joinedAt)
    if (!rest.length || (room.kind === 'MATCH' && rest.length < 2 && room.status === 'ACTIVE')) {
      return { room, status: room.status === 'OPEN' ? 'CANCELLED' : 'COMPLETE' }
    }
    if (mine.role === 'HOST' && room.kind === 'ROOM') await tx.update(speakingRoomMembers).set({ role: 'HOST' }).where(eq(speakingRoomMembers.id, rest[0]!.id))
    const talk = { ...(room.state as RoomTalk) }
    talk.hands = (talk.hands ?? []).filter(id => id !== userId)
    if (room.format === 'TURNS' && room.status === 'ACTIVE' && talk.speaker === userId) {
      talk.speaker = nextSpeaker(talk, rest.map(r => r.userId))
      talk.turnEndsAt = talk.speaker ? new Date(now.getTime() + room.turnSeconds * 1000).toISOString() : null
      talk.hands = talk.hands.filter(id => id !== talk.speaker)
    }
    const [next] = await tx.update(speakingRooms).set({ state: talk as Record<string, unknown>, updatedAt: now }).where(eq(speakingRooms.id, roomId)).returning()
    return { room: next!, status: next!.status }
  })
  if (!out) return
  if (out.status === 'CANCELLED') {
    await db.update(speakingRooms).set({ status: 'CANCELLED', endedAt: new Date(), updatedAt: new Date() }).where(eq(speakingRooms.id, roomId))
    clearRoomTimer(roomId)
    lobbyChanged()
    return
  }
  if (out.status === 'COMPLETE') return completeRoom(roomId)
  scheduleRoom(out.room)
  await broadcastRoom(roomId)
}

/**
 * The room ends (time is up, the host ended it, everyone left): everyone's time counts, and those who
 * talked long enough get their XP.
 */
export async function completeRoom(roomId: string) {
  const db = useDb()
  const done = await db.transaction(async (tx) => {
    const [room] = await tx.select().from(speakingRooms).where(eq(speakingRooms.id, roomId)).for('update')
    if (!room || !ACTIVE_STATUSES.includes(room.status)) return null
    const now = new Date()
    const end = room.endsAt && room.endsAt < now ? room.endsAt : now
    const status = room.status === 'ACTIVE' ? 'COMPLETED' : 'EXPIRED'
    const members = await tx.select().from(speakingRoomMembers).where(eq(speakingRoomMembers.roomId, roomId))
    for (const m of members) {
      if (m.leftAt || room.status !== 'ACTIVE') continue
      await tx.update(speakingRoomMembers).set({ activeSeconds: m.activeSeconds + secondsIn(room, m.joinedAt, end), leftAt: end }).where(eq(speakingRoomMembers.id, m.id))
    }
    const [next] = await tx.update(speakingRooms).set({ status, endedAt: end, updatedAt: now }).where(eq(speakingRooms.id, roomId)).returning()
    return next!
  })
  clearRoomTimer(roomId)
  if (!done) return
  if (done.status === 'COMPLETED' && done.startedAt) {
    const lasted = Math.round(((done.endedAt ?? new Date()).getTime() - done.startedAt.getTime()) / 1000)
    const need = Math.min(MIN_ACTIVE_SECONDS, Math.max(60, lasted - 30))
    const members = await db.select().from(speakingRoomMembers).where(and(eq(speakingRoomMembers.roomId, roomId), eq(speakingRoomMembers.removed, false)))
    for (const m of members) {
      if (m.activeSeconds >= need) await awardXpQuietly(m.userId, 'speaking', done.kind === 'MATCH' ? SPEAKING_XP.match : SPEAKING_XP.room, `speaking:room:${roomId}`)
    }
  }
  const view = await roomView(roomId)
  toRoom(roomId, { type: 'ended', room: view ? { ...view, inviteCode: null } : null })
  lobbyChanged()
}

// ---------- The talk: turns, hands, questions, host controls ----------

const timers = new Map<string, ReturnType<typeof setTimeout>>()

export function clearRoomTimer(roomId: string) {
  clearTimeout(timers.get(roomId))
  timers.delete(roomId)
}

/** Wakes the room when its time is up, or its speaker's turn is. */
export function scheduleRoom(room: Room) {
  clearRoomTimer(room.id)
  if (room.status !== 'ACTIVE' || !room.endsAt) return
  const talk = room.state as RoomTalk
  const at = Math.min(room.endsAt.getTime(), talk.turnEndsAt ? new Date(talk.turnEndsAt).getTime() : Number.POSITIVE_INFINITY)
  const wait = Math.max(200, Math.min(at - Date.now() + 100, 2_000_000_000))
  timers.set(room.id, setTimeout(() => {
    timers.delete(room.id)
    tickRoom(room.id).catch(e => console.error('[speaking] room tick failed:', e))
  }, wait))
}

export const hasRoomTimer = (roomId: string) => timers.has(roomId)

/** Ends the room if its time is up; passes the turn on if the speaker's time is up. */
export async function tickRoom(roomId: string) {
  const db = useDb()
  const [room] = await db.select().from(speakingRooms).where(eq(speakingRooms.id, roomId)).limit(1)
  if (!room || room.status !== 'ACTIVE') return clearRoomTimer(roomId)
  if (room.endsAt && room.endsAt.getTime() <= Date.now()) return completeRoom(roomId)
  const talk = room.state as RoomTalk
  if (room.format === 'TURNS' && talk.turnEndsAt && new Date(talk.turnEndsAt).getTime() <= Date.now()) {
    return act(roomId, null, { action: 'skip' })
  }
  scheduleRoom(room)
}

export type RoomAction
  = | { action: 'hand' }
    | { action: 'lower', userId: string }
    | { action: 'pass' }
    | { action: 'skip' }
    | { action: 'question', delta?: number }
    | { action: 'mute', muted: boolean }
    | { action: 'lock', locked: boolean }
    | { action: 'remove', userId: string }
    | { action: 'end' }

const HOST_ONLY = new Set(['lower', 'skip', 'lock', 'remove', 'end'])

/** A member (or, with no user, the room's clock) does something in the room. */
export async function act(roomId: string, userId: string | null, a: RoomAction) {
  const db = useDb()
  let removed: string | null = null
  let ending = false
  const next = await db.transaction(async (tx) => {
    const [room] = await tx.select().from(speakingRooms).where(eq(speakingRooms.id, roomId)).for('update')
    if (!room) throw fail(404, 'Room not found')
    if (!ACTIVE_STATUSES.includes(room.status)) throw fail(410, 'This room has ended', { code: 'ENDED' })
    const members = await tx.select().from(speakingRoomMembers)
      .where(and(eq(speakingRoomMembers.roomId, roomId), isNull(speakingRoomMembers.leftAt), eq(speakingRoomMembers.removed, false)))
      .orderBy(speakingRoomMembers.joinedAt)
    const me = userId ? members.find(m => m.userId === userId) : null
    if (userId && !me) throw fail(403, 'You are not in this room')
    // In a Quick Match there is no host: either of the two may move the talk on or end it.
    const leads = !userId || me?.role === 'HOST' || room.kind === 'MATCH'
    if (HOST_ONLY.has(a.action) && !leads && !(a.action === 'lower' && a.userId === userId)) throw fail(403, 'Only the host can do that')
    if (room.kind === 'MATCH' && (a.action === 'remove' || a.action === 'lock')) throw fail(400, 'Not in a Quick Match')

    const now = new Date()
    const talk: RoomTalk = { ...(room.state as RoomTalk), hands: [...((room.state as RoomTalk).hands ?? [])], muted: [...((room.state as RoomTalk).muted ?? [])] }
    const set: Partial<Room> = {}
    const present = members.map(m => m.userId)
    const passTurn = () => {
      talk.speaker = nextSpeaker(talk, present)
      talk.hands = talk.hands!.filter(id => id !== talk.speaker)
      talk.turnEndsAt = talk.speaker ? new Date(now.getTime() + room.turnSeconds * 1000).toISOString() : null
    }

    switch (a.action) {
      case 'hand':
        talk.hands = talk.hands!.includes(userId!) ? talk.hands!.filter(id => id !== userId) : [...talk.hands!, userId!]
        break
      case 'lower':
        talk.hands = talk.hands!.filter(id => id !== a.userId)
        break
      case 'pass':
        if (room.format !== 'TURNS' || talk.speaker !== userId) throw fail(400, 'It is not your turn')
        passTurn()
        break
      case 'skip':
        if (room.format !== 'TURNS' || room.status !== 'ACTIVE') throw fail(400, 'This room does not take turns')
        passTurn()
        break
      case 'question': {
        const [topic] = room.topicId ? await tx.select({ f: speakingTopics.followUps }).from(speakingTopics).where(eq(speakingTopics.id, room.topicId)) : []
        const count = (topic?.f.length ?? 0) + 1
        talk.question = (((talk.question ?? 0) + (a.delta ?? 1)) % count + count) % count
        break
      }
      case 'mute':
        talk.muted = a.muted ? [...new Set([...talk.muted!, userId!])] : talk.muted!.filter(id => id !== userId)
        break
      case 'lock':
        set.locked = !!a.locked
        break
      case 'remove': {
        if (a.userId === userId) throw fail(400, 'You cannot remove yourself')
        const target = members.find(m => m.userId === a.userId)
        if (!target) throw fail(404, 'Not in the room')
        await tx.update(speakingRoomMembers).set({
          removed: true, leftAt: now, activeSeconds: target.activeSeconds + (room.status === 'ACTIVE' ? secondsIn(room, target.joinedAt, now) : 0)
        }).where(eq(speakingRoomMembers.id, target.id))
        talk.hands = talk.hands!.filter(id => id !== a.userId)
        talk.order = (talk.order ?? []).filter(id => id !== a.userId)
        if (talk.speaker === a.userId) {
          present.splice(present.indexOf(a.userId), 1)
          passTurn()
        }
        removed = a.userId
        break
      }
      case 'end':
        ending = true
        return room
    }
    const [updated] = await tx.update(speakingRooms).set({ ...set, state: talk as Record<string, unknown>, updatedAt: now }).where(eq(speakingRooms.id, roomId)).returning()
    return updated!
  })
  if (ending) return completeRoom(roomId)
  if (removed) kickFromRoom(roomId, removed, { type: 'removed' })
  scheduleRoom(next)
  await broadcastRoom(roomId)
}

/** Passes a WebRTC message from one member's browser to another's. */
export async function relaySignal(roomId: string, from: string, to: string, data: unknown) {
  if (from === to) throw fail(400, 'Bad target')
  const here = connectedIn(roomId)
  if (!here.has(from) || !here.has(to)) throw fail(409, 'Not connected')
  const rows = await useDb().select({ userId: speakingRoomMembers.userId }).from(speakingRoomMembers)
    .where(and(eq(speakingRoomMembers.roomId, roomId), inArray(speakingRoomMembers.userId, [from, to]), isNull(speakingRoomMembers.leftAt), eq(speakingRoomMembers.removed, false)))
  if (rows.length !== 2) throw fail(403, 'Not in this room')
  toRoom(roomId, { type: 'signal', from, data }, to)
}

/** Whether the student may open the room's live connection. */
export async function canConnect(roomId: string, userId: string) {
  const [m] = await useDb().select({ id: speakingRoomMembers.id }).from(speakingRoomMembers)
    .innerJoin(speakingRooms, eq(speakingRooms.id, speakingRoomMembers.roomId))
    .where(and(eq(speakingRoomMembers.roomId, roomId), eq(speakingRoomMembers.userId, userId), isNull(speakingRoomMembers.leftAt), eq(speakingRoomMembers.removed, false), inArray(speakingRooms.status, ACTIVE_STATUSES)))
    .limit(1)
  return !!m
}

/** Lazily closes what should have closed (no background worker needed; the sweep calls this too). */
export async function sweepRooms() {
  const db = useDb()
  const now = new Date()
  const due = await db.select({ id: speakingRooms.id }).from(speakingRooms)
    .where(or(
      and(eq(speakingRooms.status, 'ACTIVE'), lte(speakingRooms.endsAt, now)),
      and(eq(speakingRooms.status, 'OPEN'), lte(speakingRooms.createdAt, new Date(now.getTime() - 30 * 60_000)))
    )).limit(100)
  for (const r of due) await completeRoom(r.id).catch(e => console.error('[speaking] could not close room', r.id, e))
  // Rooms whose members all closed the page without leaving (e.g. the server restarted under them).
  const open = await db.select().from(speakingRooms).where(inArray(speakingRooms.status, ACTIVE_STATUSES))
  for (const room of open) {
    if (!hasRoomTimer(room.id)) scheduleRoom(room)
    if (connectedIn(room.id).size) continue
    if (now.getTime() - room.updatedAt.getTime() < 3 * 60_000) continue
    const inRoom = await db.select({ userId: speakingRoomMembers.userId }).from(speakingRoomMembers)
      .where(and(eq(speakingRoomMembers.roomId, room.id), isNull(speakingRoomMembers.leftAt)))
    for (const m of inRoom) await leaveRoom(room.id, m.userId).catch(() => {})
  }
  return due.length
}

// ---------- Feedback after a room ----------

export async function giveFeedback(roomId: string, reviewerId: string, input: { targetId: string, rating: number, strength?: string, tip?: string }) {
  await requireSpeaker(reviewerId)
  const db = useDb()
  if (input.targetId === reviewerId) throw fail(400, 'Not yourself')
  const rating = Math.round(Number(input.rating))
  if (!(rating >= 1 && rating <= 5)) throw fail(400, 'Choose 1 to 5 stars')
  const both = await db.select({ userId: speakingRoomMembers.userId, activeSeconds: speakingRoomMembers.activeSeconds, leftAt: speakingRoomMembers.leftAt })
    .from(speakingRoomMembers).where(and(eq(speakingRoomMembers.roomId, roomId), inArray(speakingRoomMembers.userId, [reviewerId, input.targetId])))
  if (both.length !== 2) throw fail(403, 'You were not in this room together')
  const [strength, tip] = await Promise.all([cleanNote(input.strength), cleanNote(input.tip)])
  const rows = await db.insert(speakingFeedback).values({ roomId, reviewerId, targetId: input.targetId, rating, strength, tip })
    .onConflictDoUpdate({ target: [speakingFeedback.roomId, speakingFeedback.reviewerId, speakingFeedback.targetId], set: { rating, strength, tip } })
    .returning({ id: speakingFeedback.id })
  const xp = (strength || tip) ? await feedbackXp(reviewerId, `speaking:fb:${roomId}:${input.targetId}`) : 0
  return { id: rows[0]!.id, xp }
}

/** XP for helpful feedback, up to a few a day. */
export async function feedbackXp(userId: string, refKey: string) {
  const [row] = await useDb().select({ n: sql<number>`count(*)::int` }).from(xpEvents)
    .where(and(eq(xpEvents.userId, userId), eq(xpEvents.source, 'speaking'), sql`${xpEvents.refKey} like 'speaking:fb:%'`, gte(xpEvents.createdAt, tashkentDayStart())))
  if ((row?.n ?? 0) >= FEEDBACK_XP_PER_DAY) return 0
  return awardXpQuietly(userId, 'speaking', SPEAKING_XP.feedback, refKey)
}

/** After a room: who was there, and what the student told and was told. */
export async function roomSummary(roomId: string, userId: string) {
  const db = useDb()
  const view = await roomView(roomId, userId)
  if (!view) throw fail(404, 'Room not found')
  const [given, got, me] = await Promise.all([
    db.select().from(speakingFeedback).where(and(eq(speakingFeedback.roomId, roomId), eq(speakingFeedback.reviewerId, userId))),
    db.select({ rating: speakingFeedback.rating, strength: speakingFeedback.strength, tip: speakingFeedback.tip }).from(speakingFeedback)
      .where(and(eq(speakingFeedback.roomId, roomId), eq(speakingFeedback.targetId, userId))),
    db.select().from(speakingRoomMembers).where(and(eq(speakingRoomMembers.roomId, roomId), eq(speakingRoomMembers.userId, userId))).limit(1)
  ])
  const [xp] = await db.select({ amount: xpEvents.amount }).from(xpEvents).where(and(eq(xpEvents.userId, userId), eq(xpEvents.refKey, `speaking:room:${roomId}`))).limit(1)
  return {
    room: view,
    mySeconds: me[0]?.activeSeconds ?? 0,
    xp: xp?.amount ?? 0,
    given: given.map(g => ({ targetId: g.targetId, rating: g.rating, strength: g.strength, tip: g.tip })),
    received: got
  }
}

// ---------- Blocks, reports, bans ----------

export async function block(blockerId: string, blockedId: string) {
  if (blockerId === blockedId) throw fail(400, 'Not yourself')
  await useDb().insert(speakingBlocks).values({ blockerId, blockedId }).onConflictDoNothing()
}

export async function unblock(blockerId: string, blockedId: string) {
  await useDb().delete(speakingBlocks).where(and(eq(speakingBlocks.blockerId, blockerId), eq(speakingBlocks.blockedId, blockedId)))
}

export async function myBlocks(userId: string) {
  const rows = await useDb().select({ id: users.id, name: users.name, at: speakingBlocks.createdAt }).from(speakingBlocks)
    .innerJoin(users, eq(users.id, speakingBlocks.blockedId)).where(eq(speakingBlocks.blockerId, userId)).orderBy(desc(speakingBlocks.createdAt))
  return rows.map(r => ({ id: r.id, name: arenaName(r.name), at: r.at.toISOString() }))
}

const AUTO_BAN_REPORTERS = 3
const AUTO_BAN_HOURS = 24

/**
 * A student reports another in Live Speaking. Named apart from the mock sessions' `report` (the
 * public result of a token): server utils are auto-imported by name, so two `report`s would clash.
 */
export async function reportSpeaker(reporterId: string, input: { reportedId: string, reason: string, details?: string, roomId?: string | null, entryId?: string | null, alsoBlock?: boolean }) {
  const db = useDb()
  if (input.reportedId === reporterId) throw fail(400, 'Not yourself')
  if (!(REPORT_REASONS as readonly string[]).includes(input.reason)) throw fail(400, 'Choose a reason')
  const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(speakingReports)
    .where(and(eq(speakingReports.reporterId, reporterId), gte(speakingReports.createdAt, new Date(Date.now() - 86_400_000))))
  if (n >= REPORTS_PER_DAY) throw fail(429, 'You have sent a lot of reports today. Our moderators will look at them.')

  // Only about someone they met: in a room together, or a shared Daily Topic answer.
  if (input.roomId) {
    const both = await db.select({ u: speakingRoomMembers.userId }).from(speakingRoomMembers)
      .where(and(eq(speakingRoomMembers.roomId, input.roomId), inArray(speakingRoomMembers.userId, [reporterId, input.reportedId])))
    if (both.length !== 2) throw fail(403, 'You were not in this room together')
  } else if (input.entryId) {
    const [e] = await db.select({ userId: speakingDailyEntries.userId }).from(speakingDailyEntries)
      .where(and(eq(speakingDailyEntries.id, input.entryId), eq(speakingDailyEntries.shared, true)))
    if (e?.userId !== input.reportedId) throw fail(404, 'Answer not found')
  } else throw fail(400, 'Say where it happened')

  const details = typeof input.details === 'string' ? input.details.trim().slice(0, 500) || null : null
  const [row] = await db.insert(speakingReports).values({
    reporterId, reportedId: input.reportedId, roomId: input.roomId ?? null, entryId: input.entryId ?? null, reason: input.reason, details
  }).returning()
  if (input.alsoBlock) await block(reporterId, input.reportedId)

  const [who] = await db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, input.reportedId))
  notifyAdminsTelegram({
    text: `🚩 <b>Live Speaking report</b>\n${escapeTelegramHtml(who?.name || who?.email || input.reportedId)} — ${input.reason}${details ? `\n<i>${escapeTelegramHtml(details)}</i>` : ''}`,
    path: '/admin/speaking', button: 'Review'
  }).catch(() => {})

  // Several different students reporting the same person within a day: a day's pause until a moderator looks.
  const [{ r } = { r: 0 }] = await db.select({ r: sql<number>`count(distinct ${speakingReports.reporterId})::int` }).from(speakingReports)
    .where(and(eq(speakingReports.reportedId, input.reportedId), ne(speakingReports.status, 'DISMISSED'), gte(speakingReports.createdAt, new Date(Date.now() - 86_400_000))))
  if (r >= AUTO_BAN_REPORTERS) {
    const until = new Date(Date.now() + AUTO_BAN_HOURS * 3_600_000)
    await banSpeaker(input.reportedId, until)
    notifyAdminsTelegram({ text: `⛔ <b>Live Speaking</b>: ${escapeTelegramHtml(who?.name || input.reportedId)} paused for ${AUTO_BAN_HOURS}h after ${r} reports.`, path: '/admin/speaking', button: 'Review' }).catch(() => {})
  }
  return row!
}

/** Stops a student using Live Speaking until a time (null lifts it), and takes them out of rooms and the queue. */
export async function banSpeaker(userId: string, until: Date | null) {
  const db = useDb()
  const [u] = await db.select({ until: users.speakingBannedUntil }).from(users).where(eq(users.id, userId))
  if (until && u?.until && u.until > until) return
  await db.update(users).set({ speakingBannedUntil: until }).where(eq(users.id, userId))
  if (!until) return
  const rows = await db.select({ roomId: speakingRoomMembers.roomId }).from(speakingRoomMembers)
    .where(and(eq(speakingRoomMembers.userId, userId), isNull(speakingRoomMembers.leftAt)))
  for (const r of rows) {
    kickFromRoom(r.roomId, userId, { type: 'banned' })
    await leaveRoom(r.roomId, userId)
  }
  await leaveQueue(userId)
}

// ---------- The lobby ----------

/** The student's Live Speaking numbers: sessions, minutes, the streak, their average rating. */
export async function speakerStats(userId: string) {
  const db = useDb()
  const [[talk], [rating], days] = await Promise.all([
    db.select({
      sessions: sql<number>`count(*) filter (where ${speakingRoomMembers.activeSeconds} >= 60)::int`,
      seconds: sql<number>`coalesce(sum(${speakingRoomMembers.activeSeconds}), 0)::int`
    }).from(speakingRoomMembers).where(eq(speakingRoomMembers.userId, userId)),
    db.select({ avg: sql<number | null>`round(avg(${speakingFeedback.rating})::numeric, 1)::float`, n: sql<number>`count(*)::int` })
      .from(speakingFeedback).where(eq(speakingFeedback.targetId, userId)),
    db.select({ day: sql<string>`to_char((${xpEvents.createdAt} at time zone 'Asia/Tashkent')::date, 'YYYY-MM-DD')` }).from(xpEvents)
      .where(and(eq(xpEvents.userId, userId), eq(xpEvents.source, 'speaking'), gte(xpEvents.createdAt, new Date(Date.now() - 120 * 86_400_000))))
      .groupBy(sql`1`).orderBy(desc(sql`1`))
  ])
  return {
    sessions: talk?.sessions ?? 0,
    minutes: Math.round((talk?.seconds ?? 0) / 60),
    rating: rating?.avg ?? null,
    ratings: rating?.n ?? 0,
    streak: streakOf(days.map(d => d.day))
  }
}

/** Days in a row up to today (or yesterday), from a list of active days, newest first. */
export function streakOf(days: string[]) {
  const set = new Set(days)
  const today = tashkentDay()
  const back = (d: string, n: number) => new Date(new Date(`${d}T00:00:00Z`).getTime() - n * 86_400_000).toISOString().slice(0, 10)
  let at = set.has(today) ? today : back(today, 1)
  let n = 0
  while (set.has(at)) {
    n++
    at = back(at, 1)
  }
  return n
}

/** This week's most active speakers (by speaking XP since Monday, Tashkent). */
export async function topSpeakers(limit = 5) {
  const rows = await useDb().select({ id: users.id, name: users.name, level: users.currentLevel, xp: sql<number>`sum(${xpEvents.amount})::int` })
    .from(xpEvents).innerJoin(users, eq(users.id, xpEvents.userId))
    .where(and(eq(xpEvents.source, 'speaking'), gte(xpEvents.createdAt, tashkentWeekStart())))
    .groupBy(users.id).orderBy(desc(sql`4`)).limit(limit)
  return rows.map(r => ({ id: r.id, name: arenaName(r.name), level: arenaLevel(r.level), xp: r.xp }))
}

export async function lobby(userId: string) {
  const me = await arenaUser(userId)
  const [stats, rooms, top, room, queue, daily] = await Promise.all([
    speakerStats(userId), liveRooms(), topSpeakers(), myRoomNow(userId), queueStatus(userId), dailySummary(userId)
  ])
  return {
    me: {
      id: me.id, name: arenaName(me.name), level: me.level,
      guidelines: !!me.guidelinesAt,
      bannedUntil: me.bannedUntil && me.bannedUntil > new Date() ? me.bannedUntil.toISOString() : null,
      ...stats
    },
    online: onlineCount(),
    rooms,
    top,
    room,
    queue,
    daily
  }
}

export async function roomInviteCode(roomId: string) {
  const [r] = await useDb().select({ code: speakingRooms.inviteCode }).from(speakingRooms).where(eq(speakingRooms.id, roomId))
  return r?.code ?? null
}

// ---------- Moderators ----------

/** The reports queue, with who reported whom, where, and how many reports the student has had. */
export async function reportsQueue(status: string) {
  const db = useDb()
  const rows = await db.select().from(speakingReports)
    .where(status === 'ALL' ? undefined : eq(speakingReports.status, status))
    .orderBy(desc(speakingReports.createdAt)).limit(200)
  const ids = [...new Set(rows.flatMap(r => [r.reporterId, r.reportedId]))]
  const people = ids.length
    ? await db.select({ id: users.id, name: users.name, email: users.email, bannedUntil: users.speakingBannedUntil }).from(users).where(inArray(users.id, ids))
    : []
  const byId = new Map(people.map(p => [p.id, p]))
  const counts = ids.length
    ? await db.select({ id: speakingReports.reportedId, n: sql<number>`count(*)::int` }).from(speakingReports).where(inArray(speakingReports.reportedId, ids)).groupBy(speakingReports.reportedId)
    : []
  const countOf = new Map(counts.map(c => [c.id, c.n]))
  const entryIds = rows.map(r => r.entryId).filter(Boolean) as string[]
  const entries = entryIds.length ? await db.select({ id: speakingDailyEntries.id, audioRef: speakingDailyEntries.audioRef, hidden: speakingDailyEntries.hidden }).from(speakingDailyEntries).where(inArray(speakingDailyEntries.id, entryIds)) : []
  const roomIds = rows.map(r => r.roomId).filter(Boolean) as string[]
  const rooms = roomIds.length ? await db.select({ id: speakingRooms.id, title: speakingRooms.title, kind: speakingRooms.kind }).from(speakingRooms).where(inArray(speakingRooms.id, roomIds)) : []
  const who = (id: string) => {
    const p = byId.get(id)
    return { id, name: p?.name || p?.email || 'Unknown', email: p?.email ?? null, bannedUntil: p?.bannedUntil && p.bannedUntil > new Date() ? p.bannedUntil.toISOString() : null, reports: countOf.get(id) ?? 0 }
  }
  return rows.map(r => ({
    id: r.id, reason: r.reason, details: r.details, status: r.status, resolution: r.resolution, createdAt: r.createdAt.toISOString(), resolvedAt: r.resolvedAt?.toISOString() ?? null,
    reporter: who(r.reporterId), reported: who(r.reportedId),
    room: rooms.find(x => x.id === r.roomId) ?? null,
    entry: entries.find(x => x.id === r.entryId) ?? null
  }))
}

export async function resolveReport(reportId: string, adminId: string, input: { action: 'DISMISS' | 'BAN' | 'HIDE' | 'UNBAN', days?: number, note?: string }) {
  const db = useDb()
  const [r] = await db.select().from(speakingReports).where(eq(speakingReports.id, reportId))
  if (!r) throw fail(404, 'Report not found')
  let resolution = input.note?.trim() || ''
  if (input.action === 'BAN') {
    const days = Math.min(365, Math.max(1, Math.round(input.days ?? 7)))
    await banSpeaker(r.reportedId, new Date(Date.now() + days * 86_400_000))
    resolution = `Banned ${days} day(s)${resolution ? `: ${resolution}` : ''}`
  } else if (input.action === 'UNBAN') {
    await banSpeaker(r.reportedId, null)
    resolution = `Ban lifted${resolution ? `: ${resolution}` : ''}`
  } else if (input.action === 'HIDE') {
    if (!r.entryId) throw fail(400, 'This report is not about a recording')
    await db.update(speakingDailyEntries).set({ hidden: true, shared: false }).where(eq(speakingDailyEntries.id, r.entryId))
    resolution = `Recording hidden${resolution ? `: ${resolution}` : ''}`
  }
  const status = input.action === 'DISMISS' ? 'DISMISSED' : 'ACTIONED'
  await db.update(speakingReports).set({ status, resolution: resolution || (status === 'DISMISSED' ? 'Dismissed' : null), resolvedBy: adminId, resolvedAt: new Date() })
    .where(eq(speakingReports.id, reportId))
}
