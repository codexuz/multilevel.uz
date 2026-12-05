<script setup lang="ts">
/**
 * A flashcard that turns over: the card turns edge-on, the other side takes its place, and it turns
 * back to face the learner. The slot gets `side` (false = the front) and shows that side; only one
 * side is ever in the page, so a card that grows when it is turned keeps its own layout. Give each
 * card its own `key`, so the next card starts on its front without turning. People who ask for less
 * motion get the other side at once.
 */
const props = defineProps<{ flipped: boolean }>()

const side = ref(props.flipped)
const face = ref<HTMLElement | null>(null)
let turn = 0

const HALF_OUT_MS = 170
const HALF_IN_MS = 230

watch(() => props.flipped, async (to) => {
  const el = face.value
  const mine = ++turn
  if (!el || typeof el.animate !== 'function' || prefersReducedMotion()) {
    side.value = to
    return
  }
  // Over to the back turns one way, back to the front the other way.
  const dir = to ? 1 : -1
  el.getAnimations().forEach(a => a.cancel())
  await el.animate(
    [{ transform: 'rotateY(0deg) scale(1)' }, { transform: `rotateY(${90 * dir}deg) scale(0.97)` }],
    { duration: HALF_OUT_MS, easing: 'cubic-bezier(0.55, 0, 1, 0.45)', fill: 'forwards' }
  ).finished.catch(() => {})
  if (mine !== turn) return
  side.value = to
  await nextTick()
  el.getAnimations().forEach(a => a.cancel())
  el.animate(
    [{ transform: `rotateY(${-90 * dir}deg) scale(0.97)` }, { transform: 'rotateY(0deg) scale(1)' }],
    { duration: HALF_IN_MS, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.15)' }
  )
})
</script>

<template>
  <div class="[perspective:1400px]">
    <div
      ref="face"
      class="[transform-style:preserve-3d] [backface-visibility:hidden]"
      :data-side="side ? 'back' : 'front'"
    >
      <slot :side="side" />
    </div>
  </div>
</template>
