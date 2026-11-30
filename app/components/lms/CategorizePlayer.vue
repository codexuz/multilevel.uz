<script setup lang="ts">
import type { LmsCategory, LmsQuestionGrade, LmsSortItem } from '#shared/utils/lms'

/**
 * Sort cards into groups: tap a card, then a group (or drag it there). A placed card sits in its
 * group; tap it to take it back. The answer is { cardId: groupId }. After marking, each card shows
 * whether it is in the right group and, if not, which one it belongs to.
 */
const props = defineProps<{ categories: LmsCategory[], items: LmsSortItem[], modelValue: unknown, grade?: LmsQuestionGrade | null, disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: Record<string, string>] }>()
const { t } = useI18n()

const placed = computed<Record<string, string>>(() => (props.modelValue && typeof props.modelValue === 'object' && !Array.isArray(props.modelValue) ? props.modelValue as Record<string, string> : {}))
const loose = computed(() => props.items.filter(i => !placed.value[i.id]))
const inGroup = (catId: string) => props.items.filter(i => placed.value[i.id] === catId)
const selected = ref<string | null>(null)
const over = ref<string | null>(null)
const locked = computed(() => props.disabled || !!props.grade)

function put(itemId: string, catId: string | null) {
  if (locked.value) return
  const next = Object.fromEntries(Object.entries(placed.value).filter(([k]) => k !== itemId))
  if (catId) next[itemId] = catId
  emit('update:modelValue', next)
  selected.value = null
}
function tapCard(id: string) {
  if (locked.value) return
  const group = placed.value[id]
  // With a card in hand, tapping inside a group places it there (even on a card already in it).
  if (group && selected.value && selected.value !== id) return put(selected.value, group)
  if (group) return put(id, null)
  selected.value = selected.value === id ? null : id
}
function tapGroup(catId: string) {
  if (selected.value) put(selected.value, catId)
}
function drop(catId: string, e: DragEvent) {
  over.value = null
  const id = e.dataTransfer?.getData('text/plain')
  if (id) put(id, catId)
}
const expected = computed(() => (props.grade?.expected && typeof props.grade.expected === 'object' && !Array.isArray(props.grade.expected) ? props.grade.expected as Record<string, string> : {}))
const labelOf = (catId: string) => props.categories.find(c => c.id === catId)?.label ?? ''
const unsorted = computed(() => props.items.filter(i => !placed.value[i.id]))
const cardState = (id: string) => (props.grade?.matches?.[id] ? (props.grade.matches[id]!.correct ? 'correct' : 'wrong') : selected.value === id ? 'selected' : undefined)
</script>

<template>
  <div
    class="flex flex-col gap-4"
    data-testid="categorize"
  >
    <div
      v-if="loose.length && !grade"
      class="flex flex-col gap-2"
    >
      <p class="text-xs font-bold text-muted">
        {{ t('quiz.sortHint') }}
      </p>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="it in loose"
          :key="it.id"
          type="button"
          :disabled="disabled"
          draggable="true"
          class="tile flex items-center gap-2 px-3 py-2 cursor-pointer disabled:cursor-default max-w-full"
          :data-state="cardState(it.id)"
          data-testid="sort-card"
          @dragstart="$event.dataTransfer?.setData('text/plain', it.id)"
          @click="tapCard(it.id)"
        >
          <LmsMediaContent :media="it" />
        </button>
      </div>
    </div>
    <div
      class="grid gap-3"
      :class="categories.length === 2 ? 'grid-cols-2' : categories.length === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'"
    >
      <div
        v-for="c in categories"
        :key="c.id"
        role="button"
        :tabindex="selected ? 0 : -1"
        class="rounded-2xl border-2 border-dashed p-2.5 min-h-28 flex flex-col gap-2 transition-colors"
        :class="over === c.id || (selected && !locked) ? 'border-primary bg-primary/5 cursor-pointer' : 'border-accented bg-muted/40'"
        data-testid="sort-group"
        @click="tapGroup(c.id)"
        @keydown.enter="tapGroup(c.id)"
        @dragover.prevent="over = c.id"
        @dragleave="over = null"
        @drop.prevent="drop(c.id, $event)"
      >
        <p class="text-sm font-extrabold text-highlighted text-center">
          {{ c.label }}
        </p>
        <button
          v-for="it in inGroup(c.id)"
          :key="it.id"
          type="button"
          :disabled="locked"
          class="tile flex items-center gap-2 px-2.5 py-2 text-start cursor-pointer disabled:cursor-default"
          :data-state="cardState(it.id)"
          @click.stop="tapCard(it.id)"
        >
          <LmsMediaContent :media="it" />
          <span
            v-if="grade?.matches?.[it.id] && !grade.matches[it.id]!.correct && expected[it.id]"
            class="text-[11px] font-extrabold text-correct shrink-0"
          >→ {{ labelOf(expected[it.id]!) }}</span>
        </button>
      </div>
    </div>
    <div
      v-if="grade && unsorted.length"
      class="rounded-2xl border-2 border-default bg-muted/40 p-3 text-sm flex flex-col gap-1.5"
    >
      <p class="text-xs font-extrabold text-muted uppercase tracking-wide">
        {{ t('quiz.sortMissed', { n: unsorted.length }, unsorted.length) }}
      </p>
      <p
        v-for="it in unsorted"
        :key="it.id"
        class="flex items-center gap-2 font-bold text-highlighted"
      >
        <LmsMediaContent :media="it" />
        <span
          v-if="expected[it.id]"
          class="text-xs font-extrabold text-correct shrink-0"
        >→ {{ labelOf(expected[it.id]!) }}</span>
      </p>
    </div>
  </div>
</template>
