/**
 * The computer's voice for dictations without a recording (source TTS): the browser's speech
 * synthesis, in the dictation's language, at the speed asked.
 */
export function canSpeakDictation() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

export function stopDictationVoice() {
  if (canSpeakDictation()) window.speechSynthesis.cancel()
}

/** Reads `text` aloud; `onEnd` is called when it stops (finished, cut off or failed). */
export function speakDictation(text: string, lang = 'en-GB', rate = 1, onEnd?: () => void) {
  if (!canSpeakDictation() || !text.trim()) {
    onEnd?.()
    return false
  }
  const synth = window.speechSynthesis
  synth.cancel()
  const say = new SpeechSynthesisUtterance(text)
  const voices = synth.getVoices()
  say.voice = voices.find(v => v.lang === lang) ?? voices.find(v => v.lang.startsWith(lang.slice(0, 2))) ?? null
  say.lang = say.voice?.lang ?? lang
  say.rate = rate * 0.95
  say.onend = () => onEnd?.()
  say.onerror = () => onEnd?.()
  synth.speak(say)
  return true
}

/**
 * Reads a whole script one piece after another (one utterance each: long ones are cut off by some
 * browsers), from piece `from`. `onIndex` says which piece is being read; `onEnd` comes once, when
 * the last has been read or it was stopped. Stopping is how it is paused: play again from `index`.
 */
export function speakDictationQueue(
  pieces: string[],
  opts: { lang?: string, rate?: number, from?: number, onIndex?: (i: number) => void, onEnd?: (finished: boolean) => void }
) {
  let stopped = false
  let i = Math.max(0, opts.from ?? 0)
  const next = () => {
    if (stopped) return
    while (i < pieces.length && !pieces[i]?.trim()) i++
    if (i >= pieces.length) {
      stopped = true
      opts.onEnd?.(true)
      return
    }
    opts.onIndex?.(i)
    const at = i
    const ok = speakDictation(pieces[at]!, opts.lang, opts.rate, () => {
      if (stopped || at !== i) return
      i++
      next()
    })
    if (!ok) {
      stopped = true
      opts.onEnd?.(false)
    }
  }
  next()
  return {
    get index() {
      return i
    },
    stop() {
      if (stopped) return
      stopped = true
      stopDictationVoice()
      opts.onEnd?.(false)
    }
  }
}
