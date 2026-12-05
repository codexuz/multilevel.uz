<script setup lang="ts">
/**
 * A number that rolls to its new value instead of jumping: from `from` when it first appears, then
 * from whatever it shows whenever `value` changes. `delay` holds the roll back (a podium step waiting
 * its turn). Reduced motion shows the value at once.
 */
const props = withDefaults(defineProps<{
  value: number
  from?: number
  duration?: number
  delay?: number
}>(), { from: undefined, duration: 1100, delay: 0 })
const emit = defineEmits<{ start: [durationMs: number], done: [] }>()

const shown = ref(props.from ?? props.value)
let raf = 0
let timer: ReturnType<typeof setTimeout> | null = null

function roll(to: number, wait: number) {
  cancelAnimationFrame(raf)
  if (timer) clearTimeout(timer)
  const start = shown.value
  if (start === to || prefersReducedMotion()) {
    shown.value = to
    return
  }
  timer = setTimeout(() => {
    emit('start', props.duration)
    const t0 = performance.now()
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / props.duration)
      const eased = 1 - (1 - k) ** 3
      shown.value = Math.round(start + (to - start) * eased)
      if (k < 1) raf = requestAnimationFrame(step)
      else emit('done')
    }
    raf = requestAnimationFrame(step)
  }, wait)
}

onMounted(() => roll(props.value, props.delay))
watch(() => props.value, v => roll(v, 0))
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  if (timer) clearTimeout(timer)
})
</script>

<template>
  <span class="tabular-nums">{{ shown.toLocaleString() }}</span>
</template>
