<script setup lang="ts">
/**
 * Mee, Mockmee's mascot: a raindrop of knowledge with headphones and a pencil (public/mascot/*.webp,
 * made with an image model from one master so every mood is the same character). Decorative unless
 * given a `label`. Idles with a slow bob; still for reduced motion.
 */
export type MascotMood = 'happy' | 'wave' | 'think' | 'cheer' | 'oops' | 'sleep' | 'read' | 'point'

const props = withDefaults(defineProps<{
  mood?: MascotMood
  size?: number | string
  label?: string
  /** No idle motion (lists of many). */
  still?: boolean
  /** Above the fold: load at once. */
  eager?: boolean
}>(), { mood: 'happy', size: 96, label: undefined, still: false, eager: false })

const px = computed(() => (typeof props.size === 'number' ? `${props.size}px` : props.size))
</script>

<template>
  <span
    class="mee relative inline-block shrink-0"
    :class="[`mee--${mood}`, { 'mee--still': still }]"
    :style="{ width: px, height: px }"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :aria-hidden="label ? undefined : 'true'"
  >
    <img
      :src="`/mascot/${mood}.webp`"
      alt=""
      width="512"
      height="512"
      :loading="eager ? 'eager' : 'lazy'"
      decoding="async"
      draggable="false"
      class="mee-img"
    >
    <template v-if="mood === 'cheer'">
      <svg
        v-for="n in 5"
        :key="n"
        class="mee-spark"
        :class="`mee-spark--${n}`"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path
          d="M12 0c.5 6.4 2.6 8.6 9 9.2-6.4.6-8.5 2.8-9 9.2-.5-6.4-2.6-8.6-9-9.2C9.4 8.6 11.5 6.4 12 0z"
          fill="#ffc53d"
        />
      </svg>
    </template>
    <template v-if="mood === 'sleep'">
      <span class="mee-z mee-z--1">z</span>
      <span class="mee-z mee-z--2">z</span>
    </template>
  </span>
</template>

<style scoped>
.mee { user-select: none; }
.mee-img {
  width: 100%; height: 100%; object-fit: contain;
  animation: mee-bob 3.4s cubic-bezier(.45, 0, .55, 1) infinite;
  transform-origin: 50% 100%;
}
.mee--cheer .mee-img { animation: mee-hop 1.1s cubic-bezier(.3, 0, .4, 1) infinite; }
.mee--sleep .mee-img { animation: mee-breathe 4s ease-in-out infinite; }

.mee-spark { position: absolute; width: 14%; height: 14%; animation: mee-twinkle 1.6s ease-in-out infinite; }
.mee-spark--1 { top: 6%; left: 8%; }
.mee-spark--2 { top: 2%; right: 14%; width: 10%; height: 10%; animation-delay: -.4s; }
.mee-spark--3 { top: 40%; right: 0; width: 9%; height: 9%; animation-delay: -.8s; }
.mee-spark--4 { top: 46%; left: 0; width: 8%; height: 8%; animation-delay: -1.2s; }
.mee-spark--5 { top: 20%; right: 4%; width: 7%; height: 7%; animation-delay: -.2s; }

.mee-z {
  position: absolute; font-weight: 800; color: var(--color-brand-400, #8389f2); line-height: 1;
  animation: mee-drift 3s ease-in-out infinite;
}
.mee-z--1 { top: 10%; right: 14%; font-size: max(10px, 13%); }
.mee-z--2 { top: 0; right: 4%; font-size: max(8px, 9%); animation-delay: -1.5s; }

@keyframes mee-bob { 0%, 100% { transform: translateY(0) } 50% { transform: translateY(-3%) } }
@keyframes mee-hop { 0%, 100% { transform: translateY(0) scale(1, 1) } 30% { transform: translateY(-7%) scale(.98, 1.02) } 60% { transform: translateY(0) scale(1.03, .97) } }
@keyframes mee-breathe { 0%, 100% { transform: scale(1, 1) } 50% { transform: scale(1.015, .985) } }
@keyframes mee-twinkle { 0%, 100% { opacity: 1; transform: scale(1) rotate(0) } 50% { opacity: .3; transform: scale(.6) rotate(20deg) } }
@keyframes mee-drift { 0% { opacity: 0; transform: translate(0, 20%) } 30% { opacity: 1 } 100% { opacity: 0; transform: translate(30%, -60%) } }

.mee--still .mee-img, .mee--still .mee-spark, .mee--still .mee-z { animation: none; }
@media (prefers-reduced-motion: reduce) {
  .mee-img, .mee-spark, .mee-z { animation: none; }
}
</style>
