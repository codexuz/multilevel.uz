<script setup lang="ts">
import { LIVE_AVATARS } from '#shared/utils/live-avatars'

/**
 * Picking a live game avatar: a grid of still emoji; the one picked comes alive (the moving picture,
 * a little hop) and the rest stay still. Arrow keys move between them (one tab stop).
 */
const model = defineModel<string | null>({ default: null })
const { t } = useI18n()
const grid = ref<HTMLElement>()

function pick(id: string) {
  model.value = id
}
function onKey(e: KeyboardEvent) {
  const i = LIVE_AVATARS.findIndex(a => a.id === model.value)
  const cols = window.matchMedia('(min-width: 640px)').matches ? 8 : 6
  const step = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols } as Record<string, number>)[e.key]
  if (!step) return
  e.preventDefault()
  const next = LIVE_AVATARS[Math.max(0, Math.min(LIVE_AVATARS.length - 1, (i < 0 ? 0 : i) + step))]!
  pick(next.id)
  nextTick(() => grid.value?.querySelector<HTMLElement>(`[data-avatar="${next.id}"]`)?.focus())
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <div
      ref="grid"
      role="radiogroup"
      :aria-label="t('vocabLive.pickAvatar')"
      class="grid grid-cols-6 sm:grid-cols-8 gap-1.5"
      data-testid="avatar-picker"
      @keydown="onKey"
    >
      <button
        v-for="a in LIVE_AVATARS"
        :key="a.id"
        type="button"
        role="radio"
        :aria-checked="model === a.id"
        :aria-label="a.label"
        :tabindex="model === a.id || (!model && a.id === LIVE_AVATARS[0].id) ? 0 : -1"
        :data-avatar="a.id"
        class="grid place-items-center aspect-square rounded-2xl transition-[background-color,box-shadow,transform] duration-200 ease-out cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        :class="model === a.id ? 'bg-primary/12 ring-2 ring-primary scale-105' : 'hover:bg-elevated active:scale-95'"
        @click="pick(a.id)"
      >
        <GameAvatar
          :id="a.id"
          size="md"
          :animated="model === a.id"
          :class="model === a.id ? 'animate-[game-pop_450ms_ease-out_both] sm:size-12' : 'opacity-90'"
        />
      </button>
    </div>
    <p class="text-[11px] text-dimmed">
      {{ t('vocabLive.avatarCredit') }}
    </p>
  </div>
</template>
