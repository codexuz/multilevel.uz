let current: HTMLAudioElement | null = null

/** Plays a sound, pausing whichever one was playing: one speaker at a time on a page. */
export function playExclusive(audio: HTMLAudioElement) {
  if (current && current !== audio) current.pause()
  current = audio
  return audio.play()
}
