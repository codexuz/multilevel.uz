<script setup lang="ts">
/** How a place moved since yesterday: up (green), down (red) or the same (a dash). Nothing when new today. */
const props = defineProps<{ move: number | null | undefined }>()
const { t } = useI18n()
const label = computed(() => {
  const m = props.move
  if (m == null) return ''
  if (m > 0) return t('board.up', { n: m }, m)
  if (m < 0) return t('board.down', { n: -m }, -m)
  return t('board.same')
})
</script>

<template>
  <span
    v-if="move != null"
    class="inline-flex items-center gap-0.5 text-xs font-bold tabular-nums"
    :class="move > 0 ? 'text-success' : move < 0 ? 'text-error' : 'text-dimmed'"
    :title="label"
    :aria-label="label"
    data-testid="board-move"
  >
    <UIcon
      :name="move > 0 ? 'i-lucide-arrow-up' : move < 0 ? 'i-lucide-arrow-down' : 'i-lucide-minus'"
      class="size-3.5"
    />
    <span
      v-if="move"
      aria-hidden="true"
    >{{ Math.abs(move) }}</span>
  </span>
</template>
