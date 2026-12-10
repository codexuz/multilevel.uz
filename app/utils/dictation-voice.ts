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
