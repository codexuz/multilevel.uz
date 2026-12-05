<script setup lang="ts">
import { isLiveAvatar, liveAvatarMoving, liveAvatarStill } from '#shared/utils/live-avatars'

/**
 * A live game player's emoji avatar (shared/utils/live-avatars.ts): the still picture, or the moving
 * one where `animated` (only the avatar being picked). Without one, the name's first letter.
 */
const props = withDefaults(defineProps<{
  id?: string | null
  name?: string
  animated?: boolean
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
}>(), { id: null, name: '', animated: false, size: 'md' })

const box = computed(() => ({
  xs: 'size-6 text-[10px]',
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-14 text-lg',
  xl: 'size-24 text-3xl'
})[props.size])
const valid = computed(() => isLiveAvatar(props.id))
</script>

<template>
  <span
    class="relative inline-grid place-items-center shrink-0 rounded-full"
    :class="[box, valid ? '' : 'bg-elevated text-muted font-black']"
    aria-hidden="true"
  >
    <img
      v-if="valid"
      :src="animated ? liveAvatarMoving(id!) : liveAvatarStill(id!)"
      alt=""
      class="size-full object-contain"
      :loading="animated ? 'eager' : 'lazy'"
      decoding="async"
      draggable="false"
    >
    <template v-else>{{ (name || '?').trim().charAt(0).toUpperCase() }}</template>
  </span>
</template>
