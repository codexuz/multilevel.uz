import type { ComputedRef, InjectionKey } from 'vue'

/**
 * Provided by the test page (`app/pages/tests/[slug]/[skill]/index.vue`) when the student is
 * sitting a Reading or Listening test in Practice Mode (?mode=practice, never at a mock seat).
 * Enables the "Tarjima" (Translate) button in text selection toolbars.
 */
export const PRACTICE_TRANSLATOR_ENABLED: InjectionKey<ComputedRef<boolean>> = Symbol('practice-translator-enabled')

export interface TranslateAnchor {
  left: number
  right: number
  top: number
  bottom: number
}

function cleanSelectedText(range: Range | null): string {
  if (!range || range.collapsed) return ''
  const raw = range.toString().replace(/\s+/g, ' ').trim()
  if (raw.length < 2) return ''
  return raw.slice(0, 500)
}

export function usePracticeTranslator() {
  const injected = inject(PRACTICE_TRANSLATOR_ENABLED, null)
  const enabled = computed(() => !!injected?.value)
  const state = ref<{ anchor: TranslateAnchor, text: string } | null>(null)

  const canTranslate = (range: Range | null) => enabled.value && !!cleanSelectedText(range)

  function openFromRange(range: Range | null) {
    const text = cleanSelectedText(range)
    if (!enabled.value || !range || !text) return
    const r = range.getBoundingClientRect()
    window.getSelection()?.removeAllRanges()
    state.value = {
      anchor: { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
      text
    }
  }

  function close() {
    state.value = null
  }

  return { enabled, state, canTranslate, openFromRange, close }
}
