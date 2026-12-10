<script setup lang="ts">
import type { Visibility } from '#shared/utils/authoring'

/**
 * Private or Public, as two radio cards. Private: the teacher and the groups it is set to as homework.
 * Public: every signed-in user finds it on Discover, and other teachers may set it to their groups.
 */
const model = defineModel<Visibility>({ required: true })
const props = defineProps<{
  compact?: boolean
  disabled?: boolean
  /** What each choice means, when it is not homework (a dictation is not set to groups). */
  hints?: { PRIVATE: string, PUBLIC: string }
}>()
const { t } = useI18n()
const choices = computed(() => [
  { value: 'PRIVATE' as const, icon: 'i-lucide-lock', label: t('authoring.private'), hint: props.hints?.PRIVATE ?? t('authoring.privateHint') },
  { value: 'PUBLIC' as const, icon: 'i-lucide-globe', label: t('authoring.public'), hint: props.hints?.PUBLIC ?? t('authoring.publicHint') }
])
</script>

<template>
  <div
    role="radiogroup"
    :aria-label="t('authoring.visibility')"
    class="grid gap-2"
    :class="compact ? 'grid-cols-1' : 'sm:grid-cols-2'"
  >
    <button
      v-for="c in choices"
      :key="c.value"
      type="button"
      role="radio"
      :aria-checked="model === c.value"
      :disabled="disabled"
      class="flex items-start gap-3 rounded-lg border-2 text-start transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
      :class="[
        compact ? 'p-2.5' : 'p-3',
        model === c.value ? 'border-primary bg-primary/5' : 'border-default hover:border-accented'
      ]"
      :data-testid="`visibility-${c.value.toLowerCase()}`"
      @click="model = c.value"
    >
      <UIcon
        :name="c.icon"
        class="size-4 mt-0.5 shrink-0"
        :class="model === c.value ? 'text-primary' : 'text-muted'"
      />
      <span class="min-w-0">
        <span class="block text-sm font-extrabold text-highlighted">{{ c.label }}</span>
        <span class="block text-xs text-muted mt-0.5">{{ c.hint }}</span>
      </span>
    </button>
  </div>
</template>
