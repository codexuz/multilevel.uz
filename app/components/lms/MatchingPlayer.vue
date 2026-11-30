<script setup lang="ts">
import type { LmsMatchSide, LmsQuestionGrade } from '#shared/utils/lms'

/**
 * Tap-to-match (Duolingo style): tap an item on one side, then its pair on the other. A pair takes a
 * colour and a number on both sides; tapping a paired item frees it. The answer is
 * { leftId: rightKey }. After marking, each left item shows whether it was right and, if not, its pair.
 */
const props = defineProps<{ left: LmsMatchSide[], right: LmsMatchSide[], modelValue: unknown, grade?: LmsQuestionGrade | null, disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: Record<string, string>] }>()
const { t } = useI18n()

const pairs = computed<Record<string, string>>(() => (props.modelValue && typeof props.modelValue === 'object' && !Array.isArray(props.modelValue) ? props.modelValue as Record<string, string> : {}))
const rightToLeft = computed(() => Object.fromEntries(Object.entries(pairs.value).map(([l, r]) => [r, l])))
const picked = ref<{ side: 'left' | 'right', id: string } | null>(null)

const order = computed(() => props.left.map(l => l.id).filter(id => pairs.value[id]))
const pairNo = (leftId: string) => order.value.indexOf(leftId)
const COLORS = ['bg-sky-500', 'bg-violet-500', 'bg-amber-500', 'bg-pink-500', 'bg-teal-500', 'bg-orange-500', 'bg-indigo-500', 'bg-lime-600']

function tap(side: 'left' | 'right', id: string) {
  if (props.disabled || props.grade) return
  const paired = side === 'left' ? pairs.value[id] : rightToLeft.value[id]
  if (paired) {
    const drop = side === 'left' ? id : paired
    emit('update:modelValue', Object.fromEntries(Object.entries(pairs.value).filter(([k]) => k !== drop)))
    picked.value = null
    return
  }
  if (!picked.value || picked.value.side === side) {
    picked.value = picked.value?.id === id ? null : { side, id }
    return
  }
  const leftId = side === 'left' ? id : picked.value.id
  const rightKey = side === 'right' ? id : picked.value.id
  emit('update:modelValue', { ...pairs.value, [leftId]: rightKey })
  picked.value = null
}

function stateOf(side: 'left' | 'right', id: string): string | undefined {
  const leftId = side === 'left' ? id : rightToLeft.value[id]
  if (props.grade?.matches && leftId) return props.grade.matches[leftId]?.correct ? 'correct' : 'wrong'
  if (picked.value?.side === side && picked.value.id === id) return 'selected'
  return undefined
}
const expected = computed(() => (props.grade?.expected && typeof props.grade.expected === 'object' && !Array.isArray(props.grade.expected) ? props.grade.expected as Record<string, string> : {}))
const rightById = computed(() => new Map(props.right.map(r => [r.id, r])))
const wrongs = computed(() => props.left.filter(l => props.grade?.matches?.[l.id] && !props.grade.matches[l.id]!.correct))
</script>

<template>
  <div
    class="flex flex-col gap-3"
    data-testid="matching"
  >
    <p
      v-if="!grade"
      class="text-xs font-bold text-muted"
    >
      {{ t('quiz.matchHint') }}
    </p>
    <div class="grid grid-cols-2 gap-2.5 sm:gap-4">
      <div
        v-for="side in (['left', 'right'] as const)"
        :key="side"
        class="flex flex-col gap-2.5"
      >
        <button
          v-for="item in (side === 'left' ? left : right)"
          :key="item.id"
          type="button"
          :disabled="disabled"
          class="tile relative flex items-center gap-2 px-3 py-3 min-h-14 text-start cursor-pointer disabled:cursor-default"
          :class="(side === 'left' ? pairs[item.id] : rightToLeft[item.id]) && !grade ? 'opacity-90' : ''"
          :data-state="stateOf(side, item.id)"
          :data-testid="`match-${side}`"
          @click="tap(side, item.id)"
        >
          <span
            v-if="(side === 'left' ? pairs[item.id] : rightToLeft[item.id]) && !grade"
            class="size-6 shrink-0 rounded-full text-white text-xs font-extrabold grid place-items-center"
            :class="COLORS[pairNo(side === 'left' ? item.id : rightToLeft[item.id]!) % COLORS.length]"
          >{{ pairNo(side === 'left' ? item.id : rightToLeft[item.id]!) + 1 }}</span>
          <LmsMediaContent :media="item" />
        </button>
      </div>
    </div>
    <ul
      v-if="wrongs.length && expected && Object.keys(expected).length"
      class="rounded-2xl border-2 border-default bg-muted/40 p-3 text-sm flex flex-col gap-1"
    >
      <li class="text-xs font-extrabold text-muted uppercase tracking-wide">
        {{ t('quiz.rightPairs') }}
      </li>
      <li
        v-for="l in wrongs"
        :key="l.id"
        class="flex items-center gap-2 font-bold text-highlighted"
      >
        <span>{{ l.text || '🖼' }}</span>
        <UIcon
          name="i-lucide-arrow-right"
          class="size-4 text-correct"
        />
        <span>{{ rightById.get(expected[l.id] ?? '')?.text || '🖼' }}</span>
      </li>
    </ul>
  </div>
</template>
