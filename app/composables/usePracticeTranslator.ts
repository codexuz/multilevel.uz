import type { ComputedRef, InjectionKey } from 'vue'

/**
 * Provided by test pages (Practice Mode Reading/Listening) and review pages so students can
 * select text and click the "Tarjima" (Translate) button to open the draggable translator popover.
 */
export const PRACTICE_TRANSLATOR_ENABLED: InjectionKey<ComputedRef<boolean>> = Symbol('practice-translator-enabled')

export interface TranslateAnchor {
  left: number
  right: number
  top: number
  bottom: number
}

// Ensures only one translator popover is open across split panes (passage / transcript / questions).
const activePopoverId = ref<symbol | null>(null)

function cleanSelectedText(range: Range | null): string {
  if (!range || range.collapsed) return ''
  const raw = range.toString().replace(/\s+/g, ' ').trim()
  if (raw.length < 2) return ''
  return raw.slice(0, 500)
}

export function usePracticeTranslator() {
  const id = Symbol('translator-instance')
  const injected = inject(PRACTICE_TRANSLATOR_ENABLED, null)
  const enabled = computed(() => !!injected?.value)
  const state = ref<{ anchor: TranslateAnchor, text: string } | null>(null)

  watch(activePopoverId, (cur) => {
    if (cur !== id) state.value = null
  })

  const canTranslate = (range: Range | null) => enabled.value && !!cleanSelectedText(range)

  function openFromRange(range: Range | null) {
    const text = cleanSelectedText(range)
    if (!enabled.value || !range || !text) return
    const r = range.getBoundingClientRect()
    window.getSelection()?.removeAllRanges()
    activePopoverId.value = id
    state.value = {
      anchor: { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
      text
    }
  }

  function close() {
    state.value = null
    if (activePopoverId.value === id) activePopoverId.value = null
  }

  onBeforeUnmount(() => {
    if (activePopoverId.value === id) activePopoverId.value = null
  })

  return { enabled, state, canTranslate, openFromRange, close }
}
