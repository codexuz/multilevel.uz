<script setup lang="ts">
import type { AudioRange } from '#shared/utils/full-recording'
/**
 * Interactive Listening audio player shown in Practice Mode (no timers, full playback control):
 * play/pause, -10s / +10s seek, scrubber bar, speed toggle (0.75×–1.5×), and mute toggle.
 * Automatically picks the current part's recording when available, or falls back to the full test recording;
 * a part with a confirmed place in the full recording (`ranges`, by part index) plays only its stretch of it.
 */
const props = defineProps<{
  fullUrl?: string | null
  partUrls?: Record<number, string>
  ranges?: Record<number, AudioRange | null | undefined>
  currentPart: number
  partLabel?: string
}>()

const { t } = useI18n()

const activeUrl = computed(() => {
  const partSrc = props.partUrls?.[props.currentPart]
  return partSrc || props.fullUrl || ''
})
const usingPartAudio = computed(() => !!props.partUrls?.[props.currentPart])

const audioEl = ref<HTMLAudioElement | null>(null)
const playing = ref(false)
const current = ref(0)
const duration = ref(0)
const muted = ref(false)
const rate = ref(1)
const failed = ref(false)
const RATES = [0.75, 1, 1.25, 1.5]

/** The current part's stretch of the full recording, when it has one: the bar shows and plays only that. */
const range = computed(() => (usingPartAudio.value ? null : props.ranges?.[props.currentPart] ?? null))
const offset = computed(() => range.value?.start ?? 0)
const span = computed(() => (range.value ? range.value.end - range.value.start : duration.value))
const lo = () => range.value?.start ?? 0
const hi = () => range.value?.end ?? (duration.value || audioEl.value?.duration || 0)

const fmt = (sec: number) => {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

watch(activeUrl, () => {
  const a = audioEl.value
  if (a) {
    a.pause()
    a.currentTime = 0
  }
  playing.value = false
  current.value = 0
  duration.value = 0
  failed.value = false
})

// Another part of the same recording: go to its start.
watch(() => [range.value?.start, range.value?.end], () => {
  const a = audioEl.value
  if (!a) return
  a.pause()
  if (range.value && a.readyState > 0) a.currentTime = range.value.start
  current.value = range.value?.start ?? 0
})

function onLoaded(e: Event) {
  const a = e.target as HTMLAudioElement
  duration.value = a.duration || 0
  if (range.value && (a.currentTime < range.value.start || a.currentTime >= range.value.end)) a.currentTime = range.value.start
}

function onTime(e: Event) {
  const a = e.target as HTMLAudioElement
  current.value = a.currentTime || 0
  if (range.value && a.currentTime >= range.value.end) {
    a.pause()
    a.currentTime = range.value.end
    current.value = range.value.end
  }
}

async function togglePlay() {
  const a = audioEl.value
  if (!a || !activeUrl.value) return
  if (!a.paused) {
    a.pause()
    return
  }
  failed.value = false
  if (range.value && (a.currentTime < range.value.start || a.currentTime >= range.value.end - 0.2)) a.currentTime = range.value.start
  try {
    a.playbackRate = rate.value
    await a.play()
  } catch {
    failed.value = true
  }
}

function skip(delta: number) {
  const a = audioEl.value
  if (!a) return
  const target = Math.max(lo(), Math.min(hi(), a.currentTime + delta))
  a.currentTime = target
  current.value = target
}

function onSeek(e: Event) {
  const a = audioEl.value
  if (!a) return
  const val = Number((e.target as HTMLInputElement).value) + offset.value
  if (!Number.isFinite(val)) return
  a.currentTime = Math.max(lo(), Math.min(hi(), val))
  current.value = a.currentTime
}

function cycleRate() {
  const next = RATES[(RATES.indexOf(rate.value) + 1) % RATES.length]!
  rate.value = next
  if (audioEl.value) audioEl.value.playbackRate = next
}

function toggleMute() {
  muted.value = !muted.value
  if (audioEl.value) audioEl.value.muted = muted.value
}

onBeforeUnmount(() => {
  audioEl.value?.pause()
})
</script>

<template>
  <div
    v-if="activeUrl"
    class="shrink-0 border-b border-default bg-elevated/60 px-3 sm:px-5 py-2.5 flex flex-wrap items-center gap-2 sm:gap-3"
    data-testid="practice-audio-bar"
  >
    <audio
      ref="audioEl"
      :src="activeUrl"
      preload="metadata"
      @play="playing = true"
      @pause="playing = false"
      @ended="playing = false"
      @error="failed = true; playing = false"
      @loadedmetadata="onLoaded"
      @timeupdate="onTime"
    />

    <!-- Transport Controls -->
    <div class="flex items-center gap-1">
      <UButton
        icon="i-lucide-rotate-ccw"
        color="neutral"
        variant="ghost"
        size="sm"
        :aria-label="t('practiceMode.rewind10')"
        @click="skip(-10)"
      />
      <UButton
        :icon="playing ? 'i-lucide-pause' : 'i-lucide-play'"
        color="primary"
        variant="solid"
        size="sm"
        class="rounded-full"
        :aria-label="playing ? t('practiceMode.pause') : t('practiceMode.play')"
        data-testid="practice-audio-toggle"
        @click="togglePlay"
      />
      <UButton
        icon="i-lucide-rotate-cw"
        color="neutral"
        variant="ghost"
        size="sm"
        :aria-label="t('practiceMode.forward10')"
        @click="skip(10)"
      />
    </div>

    <!-- Scrubber & Time -->
    <div class="flex-1 min-w-44 flex items-center gap-2.5">
      <span class="text-xs font-semibold tabular-nums text-toned shrink-0">{{ fmt(current - offset) }}</span>
      <input
        type="range"
        :min="0"
        :max="span || 100"
        :step="0.25"
        :value="Math.max(0, current - offset)"
        :aria-label="t('practiceMode.seekAudio')"
        class="flex-1 h-1.5 accent-primary cursor-pointer"
        @input="onSeek"
      >
      <span class="text-xs font-semibold tabular-nums text-muted shrink-0">{{ fmt(span) }}</span>
    </div>

    <!-- Speed, Mute & Source Indicator -->
    <div class="flex items-center gap-1.5">
      <UBadge
        v-if="(usingPartAudio || range) && partLabel"
        :label="partLabel"
        color="neutral"
        variant="subtle"
        size="xs"
        class="max-md:hidden"
      />
      <UButton
        :label="`${rate}×`"
        color="neutral"
        variant="outline"
        size="xs"
        class="tabular-nums font-bold min-w-12 justify-center"
        :aria-label="t('practiceMode.speed')"
        @click="cycleRate"
      />
      <UButton
        :icon="muted ? 'i-lucide-volume-x' : 'i-lucide-volume-2'"
        color="neutral"
        variant="ghost"
        size="xs"
        :aria-label="muted ? t('practiceMode.unmute') : t('practiceMode.mute')"
        @click="toggleMute"
      />
    </div>

    <span
      v-if="failed"
      class="text-xs font-semibold text-error"
    >
      {{ t('practiceMode.audioFailed') }}
    </span>
  </div>
</template>
