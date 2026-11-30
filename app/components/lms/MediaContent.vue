<script setup lang="ts">
import type { LmsMedia } from '#shared/utils/lms'

/** A choice, match side or card as the student sees it: its picture, its text and a speaker for its sound. */
defineProps<{ media: LmsMedia, stacked?: boolean }>()
</script>

<template>
  <span
    class="flex min-w-0 flex-1"
    :class="stacked ? 'flex-col items-center gap-2 text-center' : 'items-center gap-2.5'"
  >
    <img
      v-if="media.imageRef"
      :src="mediaUrl(media.imageRef)"
      alt=""
      loading="lazy"
      class="object-cover rounded-xl bg-muted shrink-0"
      :class="stacked ? 'w-full aspect-[4/3]' : 'size-12'"
    >
    <span
      v-if="media.text || media.audioRef"
      class="flex items-center gap-2 min-w-0"
      :class="stacked ? 'justify-center' : 'flex-1'"
    >
      <LmsSoundButton
        v-if="media.audioRef"
        :src="media.audioRef"
        size="sm"
      />
      <span
        v-if="media.text"
        class="text-sm sm:text-base font-bold text-highlighted leading-snug break-words min-w-0"
      >{{ media.text }}</span>
    </span>
  </span>
</template>
