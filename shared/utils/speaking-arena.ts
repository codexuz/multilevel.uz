/**
 * Live Speaking (server/utils/speaking-arena.ts): the rules the server and the pages share — levels,
 * room settings, who Quick Match may pair, whose turn it is, rewards and what a report can be about.
 */

export const ARENA_LEVELS = ['A2', 'B1', 'B2', 'C1'] as const
export type ArenaLevel = (typeof ARENA_LEVELS)[number]

export const ROOM_CATEGORIES = [
  { id: 'IELTS', icon: 'i-lucide-mic' },
  { id: 'DISCUSSION', icon: 'i-lucide-messages-square' },
  { id: 'DEBATE', icon: 'i-lucide-swords' },
  { id: 'PODCAST', icon: 'i-lucide-podcast' },
  { id: 'PICTURE', icon: 'i-lucide-image' },
  { id: 'VOCABULARY', icon: 'i-lucide-book-a' }
] as const
export type RoomCategory = (typeof ROOM_CATEGORIES)[number]['id']
export const ROOM_CATEGORY_IDS = ROOM_CATEGORIES.map(c => c.id) as RoomCategory[]
export const categoryIcon = (id?: string | null) => ROOM_CATEGORIES.find(c => c.id === id)?.icon ?? 'i-lucide-messages-square'

/** Room settings a student chooses from: how many people, how many minutes, a turn's seconds. */
export const ROOM_SIZES = [2, 4, 6] as const
/** Minutes a room lasts. */
export const ROOM_MINUTES = [10, 15, 20] as const
/** Seconds a speaker's turn lasts. */
export const TURN_SECONDS = [60, 90, 120] as const
/** Minutes a Quick Match conversation lasts. */
export const MATCH_MINUTES = [5, 10, 15] as const

/** What Quick Match talks about, and the topic categories each draws from. */
export const MATCH_TOPICS = {
  RANDOM: ['DISCUSSION', 'IELTS', 'DEBATE', 'PICTURE'],
  IELTS: ['IELTS'],
  DAILY: ['DISCUSSION'],
  EDUCATION: ['DISCUSSION', 'DEBATE', 'IELTS']
} as const satisfies Record<string, RoomCategory[]>
export type MatchTopic = keyof typeof MATCH_TOPICS
export const MATCH_TOPIC_IDS = Object.keys(MATCH_TOPICS) as MatchTopic[]

/** How long a proposed pair has to accept, and how long a waiting student counts as still there. */
export const MATCH_ACCEPT_SECONDS = 20
export const QUEUE_ALIVE_SECONDS = 25
/** After this long waiting, "similar level" also takes the level next to theirs. */
export const WIDEN_AFTER_SECONDS = 30

export const levelIndex = (level?: string | null) => Math.max(0, ARENA_LEVELS.indexOf((level ?? 'B1') as ArenaLevel))
export const levelDistance = (a?: string | null, b?: string | null) => Math.abs(levelIndex(a) - levelIndex(b))

export interface QueueEntry {
  userId: string
  level: string
  topic: string
  similarLevel: boolean
  /** Seconds they have waited. */
  waited: number
}

/**
 * Whether two waiting students may be paired: never oneself; a student who asked for similar levels
 * takes the same level, and the next one once they have waited a while; "any level" takes anyone.
 */
export function canPair(a: QueueEntry, b: QueueEntry): boolean {
  if (a.userId === b.userId) return false
  const d = levelDistance(a.level, b.level)
  const fits = (x: QueueEntry) => !x.similarLevel || d === 0 || (d === 1 && x.waited >= WIDEN_AFTER_SECONDS)
  return fits(a) && fits(b)
}

/**
 * How good a pair is (lower is better): the same level first, the same topic next, someone not met
 * lately before someone just met, then whoever waited longest.
 */
export function pairCost(a: QueueEntry, b: QueueEntry, recentlyMet: boolean): number {
  return levelDistance(a.level, b.level) * 100
    + (a.topic === b.topic || a.topic === 'RANDOM' || b.topic === 'RANDOM' ? 0 : 20)
    + (recentlyMet ? 50 : 0)
    - Math.min(b.waited, 60) / 10
}

/** The best partner for `me` among those waiting, or null. */
export function bestPartner(me: QueueEntry, others: QueueEntry[], recent: Set<string>, blocked: Set<string>): QueueEntry | null {
  let best: QueueEntry | null = null
  let cost = Number.POSITIVE_INFINITY
  for (const o of others) {
    if (blocked.has(o.userId) || !canPair(me, o)) continue
    const c = pairCost(me, o, recent.has(o.userId))
    if (c < cost) {
      cost = c
      best = o
    }
  }
  return best
}

/** The topic a pair talks about: one's choice when the other said random; random when they differ. */
export function pairTopic(a: string, b: string): MatchTopic {
  if (a === b) return a as MatchTopic
  if (a === 'RANDOM') return b as MatchTopic
  if (b === 'RANDOM') return a as MatchTopic
  return 'RANDOM'
}

/** The state of a room's talk, kept on the room (speaking_rooms.state). */
export interface RoomTalk {
  /** TURNS: the speaking order (user ids) and whose turn it is. */
  order?: string[]
  speaker?: string | null
  turnEndsAt?: string | null
  /** Who asked to speak next (TURNS), or raised a hand (FREE), in order. */
  hands?: string[]
  /** Which question of the topic card is showing (0 = the main one). */
  question?: number
  /** Mics the members turned off. */
  muted?: string[]
}

/**
 * The next speaker in TURNS: the first who asked to speak (and is still here), otherwise the next
 * in the order after the current one, skipping those who left.
 */
export function nextSpeaker(talk: RoomTalk, present: string[]): string | null {
  const here = new Set(present)
  const asked = (talk.hands ?? []).find(id => here.has(id) && id !== talk.speaker)
  if (asked) return asked
  const order = (talk.order ?? []).filter(id => here.has(id))
  if (!order.length) return null
  const at = talk.speaker ? order.indexOf(talk.speaker) : -1
  return order[(at + 1) % order.length] ?? null
}

/** A name as other students see it: the first name and the family name's initial ("Aziza K."). */
export function arenaName(name?: string | null): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'Student'
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]![0]!.toUpperCase()}.` : parts[0]!
}

export const REPORT_REASONS = ['RUDE', 'HARASSMENT', 'INAPPROPRIATE', 'SPAM', 'NOT_ENGLISH', 'OTHER'] as const
export type ReportReason = (typeof REPORT_REASONS)[number]

/** XP for speaking, each paid once (a reference key), feedback up to a few a day. */
export const SPEAKING_XP = { room: 10, match: 10, daily: 10, feedback: 2 } as const
/** Feedback notes that pay XP in a day. */
export const FEEDBACK_XP_PER_DAY = 5
/** A room or a match pays when they stayed this long while it was active (or until it ended). */
export const MIN_ACTIVE_SECONDS = 180
export const ROOMS_PER_HOUR = 5
export const REPORTS_PER_DAY = 10
/** The Daily Topic answer: how long it may be. */
export const DAILY_MIN_SECONDS = 20
export const DAILY_MAX_SECONDS = 120
export const FEEDBACK_MAX = 280
