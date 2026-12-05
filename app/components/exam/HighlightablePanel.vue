<script setup lang="ts">
const props = defineProps<{
  /** Offer Save word (My Words) for a word or short phrase selected here, to a signed-in student. */
  saveWords?: boolean
  /** The part the text belongs to, kept with a saved word. */
  partId?: string
}>()
const { t } = useI18n()
const COLORS = [
  { value: '#fef08a', label: 'Yellow' },
  { value: '#bbf7d0', label: 'Green' },
  { value: '#fbcfe8', label: 'Pink' },
  { value: '#bfdbfe', label: 'Blue' }
]

const { container, highlights, popup, addHighlight, updateComment, removeHighlight, closePopup, onMouseUp, onContextMenu, selection } = useHighlighter()
const pick = useWordPick()
const translator = usePracticeTranslator()
const canSaveWord = computed(() => props.saveWords && popup.value.visible && !popup.value.highlightId && pick.canSave(selection()))
const canTranslate = computed(() => popup.value.visible && !popup.value.highlightId && translator.canTranslate(selection()))

function saveWord() {
  const range = selection()
  closePopup()
  pick.saveRange(range, props.partId)
}

function translateSelection() {
  const range = selection()
  closePopup()
  translator.openFromRange(range)
}

const noteOpen = ref(false)
const activeId = ref<string | null>(null)
const activeComment = computed(() => highlights.value.find(h => h.id === activeId.value)?.comment ?? '')

function openNote(id: string | null) {
  const target = id ?? addHighlight('#fef08a')
  if (!target) return
  activeId.value = target
  noteOpen.value = true
  closePopup()
}

// Kept fully inside the panel, whatever its width (it is wider on phones, with bigger buttons).
const toolbar = ref<{ $el: HTMLElement } | null>(null)
const shift = ref(0)
watch(() => [popup.value.visible, popup.value.x, popup.value.y], async () => {
  shift.value = 0
  if (!popup.value.visible) return
  await nextTick()
  const el = toolbar.value?.$el
  const box = container.value?.getBoundingClientRect()
  if (!el || !box) return
  const r = el.getBoundingClientRect()
  const left = Math.max(box.left, 0) + 8
  const right = Math.min(box.right, window.innerWidth) - 8
  if (r.left < left) shift.value = left - r.left
  else if (r.right > right) shift.value = right - r.right
})

function saveNote(text: string) {
  if (activeId.value) updateComment(activeId.value, text)
}
</script>

<template>
  <div
    ref="container"
    class="relative h-full"
    @mouseup="onMouseUp"
    @contextmenu="onContextMenu"
  >
    <slot />

    <template v-if="popup.visible">
      <div
        class="fixed inset-0 z-40"
        @click="closePopup"
      />
      <UCard
        ref="toolbar"
        class="absolute z-50 -translate-x-1/2 shadow-lg"
        :style="{ left: `${popup.x + shift}px`, top: `${popup.y}px` }"
        :ui="{ body: 'p-1 sm:p-1 flex items-center gap-1' }"
        @mousedown.prevent.stop
        @mouseup.stop
        @click.stop
      >
        <template v-if="popup.highlightId">
          <UTooltip :text="t('exam.editNote')">
            <UButton
              icon="i-lucide-message-square-plus"
              color="neutral"
              variant="ghost"
              size="sm"
              @mousedown.prevent.stop="openNote(popup.highlightId)"
            />
          </UTooltip>
          <UTooltip :text="t('exam.removeHighlight')">
            <UButton
              icon="i-lucide-trash-2"
              color="error"
              variant="ghost"
              size="sm"
              @mousedown.prevent.stop="removeHighlight(popup.highlightId!)"
            />
          </UTooltip>
        </template>
        <template v-else>
          <UTooltip
            v-for="c in COLORS"
            :key="c.value"
            :text="c.label"
          >
            <UButton
              size="sm"
              variant="outline"
              color="neutral"
              square
              class="rounded-full size-6 pointer-coarse:size-8 p-0"
              :style="{ backgroundColor: c.value }"
              :aria-label="t('exam.highlight', { colour: t(`exam.colour.${c.label}`) })"
              @mousedown.prevent.stop="addHighlight(c.value)"
            />
          </UTooltip>
          <USeparator
            orientation="vertical"
            class="h-4 mx-1"
          />
          <UTooltip :text="t('exam.addNote')">
            <UButton
              icon="i-lucide-message-square-plus"
              color="neutral"
              variant="ghost"
              size="sm"
              @mousedown.prevent.stop="openNote(null)"
            />
          </UTooltip>
          <UTooltip
            v-if="canSaveWord"
            :text="t('words.save')"
          >
            <UButton
              icon="i-lucide-book-plus"
              color="neutral"
              variant="ghost"
              size="sm"
              data-testid="save-word"
              :aria-label="t('words.save')"
              @mousedown.prevent.stop="saveWord"
            />
          </UTooltip>
          <UButton
            v-if="canTranslate"
            icon="i-lucide-languages"
            :label="t('practiceMode.translateBtn')"
            color="primary"
            variant="soft"
            size="xs"
            data-testid="translate-selection"
            @mousedown.prevent.stop="translateSelection"
          />
        </template>
      </UCard>
    </template>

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

    <ExamNotesSlideover
      v-model:open="noteOpen"
      :title="t('exam.highlightNote')"
      :model-value="activeComment"
      @update:model-value="saveNote"
    />
  </div>
</template>
