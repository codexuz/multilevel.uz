import type { InjectionKey, Ref } from 'vue'

/**
 * Plays the moment in a Listening recording a quoted piece of evidence is heard (the review's
 * transcript panel provides it, `available` while one is shown); `hear` is false when the quote is
 * not found in the transcript.
 */
export interface HearQuote {
  available: Ref<boolean>
  hear: (quote: string) => boolean
}

export const HEAR_QUOTE: InjectionKey<HearQuote> = Symbol('hear-quote')
