/**
 * Live Speaking's open connections (Server-Sent Events), in memory: the lobby pages (who is online,
 * the rooms, Quick Match news) and each room's members (the room's state, and the WebRTC offers,
 * answers and candidates their browsers exchange to hear each other). Single process, like
 * utils/events.ts; a deployment of several instances would put this behind Redis pub/sub.
 */

export interface HubConn {
  userId: string
  push: (message: string) => Promise<void>
  close?: () => Promise<void>
}

const lobby = new Map<string, Set<HubConn>>()
const rooms = new Map<string, Map<string, Set<HubConn>>>()
/** A member whose last connection to a room closed: left after a grace (a reload, a short drop). */
const leaving = new Map<string, ReturnType<typeof setTimeout>>()
const LEAVE_GRACE_MS = 45_000

const add = (map: Map<string, Set<HubConn>>, conn: HubConn) => {
  let set = map.get(conn.userId)
  if (!set) map.set(conn.userId, (set = new Set()))
  set.add(conn)
}
const remove = (map: Map<string, Set<HubConn>>, conn: HubConn) => {
  const set = map.get(conn.userId)
  if (!set) return 0
  set.delete(conn)
  if (!set.size) map.delete(conn.userId)
  return set.size
}
const send = (set: Iterable<HubConn> | undefined, payload: unknown) => {
  if (!set) return
  const data = JSON.stringify(payload)
  for (const c of set) c.push(data).catch(() => {})
}

/** Students on the Live Speaking pages now (lobby or a room). */
export function onlineCount() {
  const ids = new Set(lobby.keys())
  for (const members of rooms.values()) for (const id of members.keys()) ids.add(id)
  return ids.size
}

export function joinLobby(conn: HubConn) {
  add(lobby, conn)
  return () => {
    remove(lobby, conn)
    lobbyChanged()
  }
}

/** To one student's lobby pages (Quick Match news). */
export function toLobbyUser(userId: string, payload: unknown) {
  send(lobby.get(userId), payload)
}

let lobbyTimer: ReturnType<typeof setTimeout> | null = null
let lobbyBuilder: (() => Promise<unknown>) | null = null
/** How the lobby's news is put together (speaking-arena.ts sets it). */
export function setLobbyBuilder(fn: () => Promise<unknown>) {
  lobbyBuilder = fn
}
/** Something the lobby shows changed: tells every lobby page, at most once a second. */
export function lobbyChanged() {
  if (lobbyTimer || !lobbyBuilder) return
  lobbyTimer = setTimeout(async () => {
    lobbyTimer = null
    if (!lobby.size || !lobbyBuilder) return
    try {
      const payload = await lobbyBuilder()
      for (const set of lobby.values()) send(set, payload)
    } catch (e) {
      console.error('[speaking] lobby update failed:', e)
    }
  }, 1000)
}

/**
 * A member's connection to a room. `onGone` runs when they have had no connection to it for a while
 * (they closed the page without leaving).
 */
export function joinRoomHub(roomId: string, conn: HubConn, onGone: () => void) {
  let members = rooms.get(roomId)
  if (!members) rooms.set(roomId, (members = new Map()))
  add(members, conn)
  const key = `${roomId}:${conn.userId}`
  clearTimeout(leaving.get(key))
  leaving.delete(key)
  return () => {
    const m = rooms.get(roomId)
    if (!m) return
    const left = remove(m, conn)
    if (!m.size) rooms.delete(roomId)
    if (!left) {
      leaving.set(key, setTimeout(() => {
        leaving.delete(key)
        if (!rooms.get(roomId)?.has(conn.userId)) onGone()
      }, LEAVE_GRACE_MS))
    }
    lobbyChanged()
  }
}

/** Who has the room open now. */
export function connectedIn(roomId: string): Set<string> {
  return new Set(rooms.get(roomId)?.keys() ?? [])
}

/** To everyone in a room (or one member of it). */
export function toRoom(roomId: string, payload: unknown, userId?: string) {
  const members = rooms.get(roomId)
  if (!members) return
  if (userId) return send(members.get(userId), payload)
  for (const set of members.values()) send(set, payload)
}

/** Closes a member's connections to a room (removed by the host, banned): they do not get the grace. */
export function kickFromRoom(roomId: string, userId: string, payload: unknown) {
  const set = rooms.get(roomId)?.get(userId)
  if (!set) return
  send(set, payload)
  rooms.get(roomId)!.delete(userId)
  if (!rooms.get(roomId)!.size) rooms.delete(roomId)
  for (const c of set) setTimeout(() => c.close?.().catch(() => {}), 300)
}

/** Every room someone has open (for the sweep). */
export const openRoomIds = () => [...rooms.keys()]
