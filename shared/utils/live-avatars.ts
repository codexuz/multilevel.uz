/**
 * The avatars a player picks when joining a live game: Noto emoji (public/avatars, NOTICE.txt).
 * Each has a light still picture, shown everywhere, and an animated one, played only on the avatar
 * being picked.
 */
export const LIVE_AVATARS = [
  { id: '1f98a', label: 'Fox' }, { id: '1f43c', label: 'Panda' }, { id: '1f981', label: 'Lion' }, { id: '1f438', label: 'Frog' },
  { id: '1f419', label: 'Octopus' }, { id: '1f984', label: 'Unicorn' }, { id: '1f42c', label: 'Dolphin' }, { id: '1f996', label: 'T-rex' },
  { id: '1f989', label: 'Owl' }, { id: '1f427', label: 'Penguin' }, { id: '1f41d', label: 'Bee' }, { id: '1f98b', label: 'Butterfly' },
  { id: '1f422', label: 'Turtle' }, { id: '1f63a', label: 'Cat' }, { id: '1f60e', label: 'Cool' }, { id: '1f973', label: 'Party' },
  { id: '1f929', label: 'Star-struck' }, { id: '1f913', label: 'Nerd' }, { id: '1f916', label: 'Robot' }, { id: '1f47d', label: 'Alien' },
  { id: '1f47b', label: 'Ghost' }, { id: '1f680', label: 'Rocket' }, { id: '1f308', label: 'Rainbow' }, { id: '1f525', label: 'Fire' }
] as const

export type LiveAvatarId = (typeof LIVE_AVATARS)[number]['id']

export const isLiveAvatar = (id: unknown): id is LiveAvatarId => typeof id === 'string' && LIVE_AVATARS.some(a => a.id === id)

/** The still picture (everywhere) and the moving one (the avatar being picked). */
export const liveAvatarStill = (id: string) => `/avatars/${id}.svg`
export const liveAvatarMoving = (id: string) => `/avatars/${id}.webp`

/** A random avatar to start with, so nobody joins blank. */
export const randomLiveAvatar = (): LiveAvatarId => LIVE_AVATARS[Math.floor(Math.random() * LIVE_AVATARS.length)]!.id
