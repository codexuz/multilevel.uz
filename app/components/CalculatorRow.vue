<script setup lang="ts">
/**
 * One skill on the score calculator (pages/calculator): right answers or a mark, set with a slider
 * or typed in, and what it is worth beside it.
 */
const props = defineProps<{
  label: string
  icon: string
  max: number
  step?: number
  unit?: string
  result?: string | null
  resultColor?: 'success' | 'primary' | 'warning' | 'error' | 'neutral'
  hint?: string | null
}>()
const value = defineModel<number>({ required: true })
const id = useId()
const tone = computed(() => ({
  success: 'bg-success/10 text-success',
  primary: 'bg-primary/10 text-primary',
  warning: 'bg-warning/10 text-warning',
  error: 'bg-error/10 text-error',
  neutral: 'bg-elevated text-muted'
})[props.resultColor ?? 'neutral'])
</script>

<template>
  <div class="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
    <div class="flex items-center gap-3">
      <span class="size-9 shrink-0 rounded-xl bg-elevated grid place-items-center text-toned">
        <UIcon
          :name="icon"
          class="size-4.5"
        />
      </span>
      <label
        :for="id"
        class="flex-1 min-w-0"
      >
        <span class="block font-semibold text-highlighted leading-tight">{{ label }}</span>
        <span
          v-if="unit"
          class="block text-xs text-muted"
        >{{ unit }}</span>
      </label>
      <UInputNumber
        :id="id"
        v-model="value"
        :min="0"
        :max="max"
        :step="step ?? 1"
        size="sm"
        class="w-28"
        :format-options="step && step < 1 ? { minimumFractionDigits: 1 } : undefined"
      />
      <span
        class="min-w-14 text-center rounded-lg px-2 py-1.5 font-bold tabular-nums text-sm"
        :class="tone"
        aria-live="polite"
      >{{ result ?? '—' }}</span>
    </div>
    <USlider
      v-model="value"
      :min="0"
      :max="max"
      :step="step ?? 1"
      size="sm"
      :aria-label="label"
    />
    <p
      v-if="hint"
      class="text-xs text-muted -mt-1"
    >
      {{ hint }}
    </p>
  </div>
</template>
