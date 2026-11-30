<script setup lang="ts">
/**
 * A Duolingo-style speaker: plays a sound once per tap (tap again to stop). Only one sound plays at a
 * time across the page. Rendered as a span (role=button) so it can sit inside a choice tile.
 */
const props = withDefaults(defineProps<{ src: string, size?: 'sm' | 'md' | 'lg', label?: string }>(), { size: 'md', label: undefined })
const { t } = useI18n()
const playing = ref(false)
let audio: HTMLAudioElement | null = null

function toggle() {
  if (!import.meta.client) return
  if (playing.value && audio) {
    audio.pause()
    playing.value = false
    return
  }
  audio ??= new Audio(mediaUrl(props.src))
  audio.currentTime = 0
  audio.onended = () => { playing.value = false }
  audio.onpause = () => { playing.value = false }
  playExclusive(audio).then(() => { playing.value = true }).catch(() => { playing.value = false })
}
watch(() => props.src, () => {
  audio?.pause()
  audio = null
})
onBeforeUnmount(() => audio?.pause())

const box = computed(() => ({ sm: 'size-8 rounded-lg', md: 'size-11 rounded-xl', lg: 'size-16 rounded-2xl' })[props.size])
const icon = computed(() => ({ sm: 'size-4', md: 'size-5.5', lg: 'size-8' })[props.size])
</script>

<template>
  <span
    role="button"
    tabindex="0"
    class="inline-grid place-items-center shrink-0 bg-sky-500 text-white shadow-[0_3px_0_0_#0369a1] active:translate-y-0.5 active:shadow-none cursor-pointer select-none transition-transform"
    :class="box"
    :aria-label="label ?? (playing ? t('quiz.stopSound') : t('quiz.playSound'))"
    data-testid="sound-button"
    @click.stop.prevent="toggle"
    @keydown.enter.stop.prevent="toggle"
    @keydown.space.stop.prevent="toggle"
  >
    <UIcon
      :name="playing ? 'i-lucide-audio-lines' : 'i-lucide-volume-2'"
      :class="[icon, playing ? 'animate-pulse' : '']"
    />
  </span>
</template>
