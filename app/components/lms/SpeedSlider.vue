<script setup lang="ts">
/**
 * Playback speed as a slider: from `min` to `max` (0.5× to 1× unless asked) in steps of 0.1.
 * `wide`: on a phone it takes the whole row, the slider stretching.
 */
const props = withDefaults(defineProps<{ min?: number, max?: number, step?: number, wide?: boolean }>(), { min: 0.5, max: 1, step: 0.1, wide: false })
const rate = defineModel<number>({ required: true })
const { t } = useI18n()

/** 0.8 → "0.8×", 1 → "1×", 0.75 → "0.75×". */
const label = (r: number) => `${Number(r.toFixed(2))}×`
function set(e: Event) {
  const v = Number((e.target as HTMLInputElement).value)
  // Range steps in floating point (0.7000000001): keep to two places.
  if (Number.isFinite(v)) rate.value = Math.min(props.max, Math.max(props.min, Math.round(v * 100) / 100))
}
</script>

<template>
  <label
    class="items-center gap-2 text-xs font-bold text-muted select-none"
    :class="wide ? 'flex w-full sm:inline-flex sm:w-auto' : 'inline-flex'"
  >
    <UIcon
      name="i-lucide-gauge"
      class="size-4 shrink-0"
      aria-hidden="true"
    />
    <span class="sr-only">{{ t('quiz.speed') }}</span>
    <input
      type="range"
      :min="min"
      :max="max"
      :step="step"
      :value="rate"
      class="h-6 accent-(--ui-primary) cursor-pointer touch-pan-y"
      :class="wide ? 'flex-1 min-w-0 sm:flex-none sm:w-24' : 'w-24'"
      :aria-valuetext="label(rate)"
      data-testid="speed-slider"
      @input="set"
    >
    <span class="w-9 tabular-nums text-highlighted font-extrabold">{{ label(rate) }}</span>
  </label>
</template>
