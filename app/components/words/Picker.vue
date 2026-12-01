<script setup lang="ts">
/**
 * Text a student can select on a review page to save words to My Words and/or translate with the
 * draggable "Tarjima" popover: shows a compact floating action bar under the selection.
 */
const props = defineProps<{ partId?: string | null }>()
const { t } = useI18n()
const pick = useWordPick()
const translator = usePracticeTranslator()
const button = ref<{ x: number, y: number, canSave: boolean, canTranslate: boolean } | null>(null)
let range: Range | null = null

function onMouseUp(e: Event) {
  if ((e.target as HTMLElement).closest('input, textarea, select, button, a')) return
  // After the browser has settled the selection (a click inside one clears it only then).
  requestAnimationFrame(() => {
    const sel = window.getSelection()
    const r = sel && !sel.isCollapsed && sel.rangeCount ? sel.getRangeAt(0) : null
    const canSave = !!r && pick.canSave(r)
    const canTranslate = !!r && translator.canTranslate(r)
    if (!r || (!canSave && !canTranslate)) {
      button.value = null
      range = null
      return
    }
    range = r.cloneRange()
    const box = r.getBoundingClientRect()
    const vw = typeof window === 'undefined' ? 1024 : window.innerWidth
    const x = Math.min(Math.max(84, box.left + box.width / 2), vw - 84)
    const y = Math.min(box.bottom + 6, (typeof window === 'undefined' ? 768 : window.innerHeight) - 48)
    button.value = { x, y, canSave, canTranslate }
  })
}

function save() {
  const r = range
  button.value = null
  range = null
  pick.saveRange(r, props.partId)
}

function translateSelection() {
  const r = range
  button.value = null
  range = null
  translator.openFromRange(r)
}

function hide() {
  button.value = null
}
onMounted(() => document.addEventListener('scroll', hide, true))
onBeforeUnmount(() => document.removeEventListener('scroll', hide, true))
</script>

<template>
  <div
    @mouseup="onMouseUp"
    @touchend="onMouseUp"
  >
    <slot />
    <Teleport
      v-if="button"
      to="body"
    >
      <div
        class="fixed z-[59] -translate-x-1/2 flex items-center gap-1 rounded-lg border border-default bg-default p-1 shadow-lg"
        :style="{ left: `${button.x}px`, top: `${button.y}px` }"
        @mousedown.prevent.stop
      >
        <UButton
          v-if="button.canSave"
          :label="t('words.save')"
          icon="i-lucide-book-plus"
          size="xs"
          color="neutral"
          variant="ghost"
          data-testid="save-word"
          @click="save"
        />
        <UButton
          v-if="button.canTranslate"
          :label="t('practiceMode.translateBtn')"
          icon="i-lucide-languages"
          size="xs"
          color="primary"
          variant="soft"
          data-testid="translate-selection"
          @click="translateSelection"
        />
      </div>
    </Teleport>
    <WordsPopover
      v-if="pick.card.value"
      :anchor="pick.card.value.anchor"
      :word="pick.card.value.word"
      :loading="pick.card.value.loading"
      :text="pick.card.value.text"
      @close="pick.close"
      @removed="pick.close"
    />
    <ExamTranslatePopover
      v-if="translator.state.value"
      :anchor="translator.state.value.anchor"
      :text="translator.state.value.text"
      @close="translator.close"
    />
  </div>
</template>
