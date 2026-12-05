<script setup lang="ts">
import { GRAMMAR_QUESTION_TYPES } from '#shared/utils/grammar'
import { LMS_QUESTION_META, type LmsQuestionType } from '#shared/utils/lms'

/**
 * The exercise types a grammar live game asks (components/vocab/LiveHostModal.vue, and the lobby's
 * settings on the host screen): the topic's types with their question counts, ticked or not.
 */
const chosen = defineModel<LmsQuestionType[]>({ required: true })
const props = defineProps<{
  /** The topic's questions by exercise type. */
  counts: Partial<Record<LmsQuestionType, number>>
  /** Two columns (a narrow panel) instead of three. */
  compact?: boolean
}>()
const { t } = useI18n()
const uid = useId()

const options = computed(() => GRAMMAR_QUESTION_TYPES
  .map(type => ({ type, count: props.counts[type] ?? 0 }))
  .filter(o => o.count > 0))
const allChosen = computed(() => options.value.every(o => chosen.value.includes(o.type)))
function toggle(type: LmsQuestionType) {
  chosen.value = chosen.value.includes(type) ? chosen.value.filter(x => x !== type) : [...chosen.value, type]
}
function toggleAll() {
  chosen.value = allChosen.value ? [] : options.value.map(o => o.type)
}
</script>

<template>
  <div
    v-if="options.length"
    class="flex flex-col gap-2"
    data-testid="live-grammar-types"
  >
    <div class="flex items-center justify-between gap-3">
      <p
        :id="`${uid}-label`"
        class="text-sm font-medium text-default"
      >
        {{ t('vocabLive.exerciseTypes') }}
      </p>
      <UButton
        :label="allChosen ? t('vocabLive.typesNone') : t('vocabLive.typesAll')"
        size="xs"
        color="neutral"
        variant="link"
        @click="toggleAll"
      />
    </div>
    <div
      role="group"
      :aria-labelledby="`${uid}-label`"
      class="grid grid-cols-2 gap-2"
      :class="compact ? '' : 'sm:grid-cols-3'"
    >
      <button
        v-for="o in options"
        :key="o.type"
        type="button"
        role="checkbox"
        :aria-checked="chosen.includes(o.type)"
        :title="t(`lmsq.${o.type}.label`)"
        class="rounded-lg border px-2.5 py-2 text-start flex items-center gap-2 transition cursor-pointer min-w-0"
        :class="chosen.includes(o.type) ? 'border-primary bg-primary/5 text-highlighted' : 'border-default text-muted hover:border-accented'"
        :data-testid="`live-type-${o.type}`"
        @click="toggle(o.type)"
      >
        <UIcon
          :name="chosen.includes(o.type) ? 'i-lucide-square-check' : 'i-lucide-square'"
          class="size-4 shrink-0"
          :class="chosen.includes(o.type) ? 'text-primary' : 'text-dimmed'"
        />
        <UIcon
          :name="LMS_QUESTION_META[o.type].icon"
          class="size-4 shrink-0"
        />
        <span class="text-sm font-semibold truncate flex-1">{{ t(`lmsq.${o.type}.label`) }}</span>
        <span class="text-xs font-mono text-muted shrink-0">{{ o.count }}</span>
      </button>
    </div>
  </div>
</template>
