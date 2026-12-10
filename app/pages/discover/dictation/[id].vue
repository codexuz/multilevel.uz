<script setup lang="ts">
import type { DictationMode, DictationPlayback, DictationSource } from '#shared/utils/dictation'

/**
 * Playing a dictation (shared/utils/dictation.ts), played in one of two ways:
 *
 * - SEGMENTS: each segment is played on its own, a set number of times;
 * - WHOLE: the whole recording is played through (it may be paused), a set number of times, like an
 *   exam's note completion. While it may be played as often as they like, it can also be wound back.
 *
 * FULL: each segment is typed out in a box, then marked word by word. GAPS: the script is shown with
 * its blanks, numbered, as boxes in the text. What is written is kept on this device until it is
 * checked, so a reload loses nothing. Checking marks it on the server, which then shows the answers.
 */
type Part = { t: 'text', s: string } | { t: 'gap', id: string, words: number }
interface PlayerSegment { id: string, start: number, end: number, speaker: string | null, heading: string | null, speak: string | null, parts: Part[] | null }
interface PlayerDictation {
  id: string
  title: string
  description: string | null
  level: string
  category: string | null
  visibility: string
  mode: DictationMode
  source: DictationSource
  playback: DictationPlayback
  mediaUrl: string | null
  youtubeUrl: string | null
  audioOnly: boolean
  ttsLang: string
  maxPlays: number
  author: string | null
  editable: boolean
  ready: boolean
  items: number
  best: number | null
  attempts: number
  segments: PlayerSegment[]
}
interface CheckResult {
  percent: number
  best: number
  xp: number
  segments: Record<string, { expected: string, given: string, diff: Array<{ word: string, status: 'match' | 'missing' | 'extra' }>, accuracy: number, exact: boolean }> | null
  gaps: Record<string, { given: string, answer: string, right: boolean }> | null
  script: Array<{ id: string, text: string }>
}
interface MediaApi {
  play: (a: number, b: number, r?: number) => Promise<void>
  stop: () => void
  setRate: (r: number) => void
  seek: (s: number) => Promise<void>
  now: number
  length: number
}

const { t } = useI18n()
const toast = useToast()
const route = useRoute()
const id = String(route.params.id ?? '')
const { data, error } = await useFetch<PlayerDictation>(`/api/dictations/${id}`)
if (error.value || !data.value) throw createError({ statusCode: 404, message: t('dictation.notFound'), fatal: true })
const dict = computed(() => data.value!)
useSeoMeta({ title: () => `${dict.value.title} · ${t('discover.nav')}`, robots: 'noindex' })

const answers = ref<Record<string, string>>({})
const result = ref<CheckResult | null>(null)
const rate = ref(1)
const plays = ref<Record<string, number>>({})
const playing = ref<string | null>(null)
const media = ref<MediaApi | null>(null)
// A new speed takes effect at once on a recording; the computer voice takes it from its next piece.
watch(rate, r => media.value?.setRate(r))
const isTts = computed(() => dict.value.source === 'TTS')
const whole = computed(() => dict.value.playback === 'WHOLE')

const left = (segId: string) => (dict.value.maxPlays ? Math.max(0, dict.value.maxPlays - (plays.value[segId] ?? 0)) : null)
const allLeft = computed(() => dict.value.segments.every(s => left(s.id) !== 0))

function stop() {
  playing.value = null
  stopDictationVoice()
  media.value?.stop()
  if (queue) {
    queue.stop()
    queue = null
  }
  if (wholeState.value === 'playing') wholeState.value = 'paused'
}
/** Plays one segment; while marking (after Check) as often as they like. */
function play(seg: PlayerSegment) {
  if (playing.value === seg.id) return stop()
  const review = !!result.value
  if (!review && !whole.value && left(seg.id) === 0) return
  stop()
  if (!review && !whole.value) plays.value = { ...plays.value, [seg.id]: (plays.value[seg.id] ?? 0) + 1 }
  playing.value = seg.id
  if (isTts.value) speakDictation(review ? scriptOf(seg.id) : seg.speak ?? '', dict.value.ttsLang, rate.value, () => (playing.value = null))
  else media.value?.play(seg.start, seg.end, rate.value)
}
/** The whole recording in one go, segment by segment: a play of every segment. */
function playAll() {
  if (playing.value === 'all') return stop()
  if (!result.value && !allLeft.value) return
  const segs = dict.value.segments
  if (!segs.length) return
  if (!result.value) plays.value = Object.fromEntries(segs.map(s => [s.id, (plays.value[s.id] ?? 0) + 1]))
  playing.value = 'all'
  if (isTts.value) speakDictation(segs.map(s => (result.value ? scriptOf(s.id) : s.speak ?? '')).join(' '), dict.value.ttsLang, rate.value, () => (playing.value = null))
  else media.value?.play(Math.min(...segs.map(s => s.start)), Math.max(...segs.map(s => s.end)), rate.value)
}

// ---- Played through (WHOLE) ----
/** How many times the whole recording has been started from the beginning. */
const listens = ref(0)
const wholeState = ref<'idle' | 'playing' | 'paused'>('idle')
/** The computer voice: which piece of the script it is reading. */
const ttsIndex = ref(0)
let queue: ReturnType<typeof speakDictationQueue> | null = null
const listensLeft = computed(() => (dict.value.maxPlays ? Math.max(0, dict.value.maxPlays - listens.value) : null))
/** Whether it may be wound back and forth: always once checked, or when listens are not counted. */
const free = computed(() => !!result.value || !dict.value.maxPlays)
const canStart = computed(() => wholeState.value !== 'idle' || free.value || (listensLeft.value ?? 1) > 0)

function startWhole() {
  if (wholeState.value === 'playing') {
    stop()
    return
  }
  const fresh = wholeState.value === 'idle'
  if (fresh) {
    if (!canStart.value) return
    if (!result.value) listens.value++
    ttsIndex.value = 0
  }
  playing.value = null
  wholeState.value = 'playing'
  if (isTts.value) {
    const pieces = dict.value.segments.map(s => (result.value ? scriptOf(s.id) : s.speak ?? ''))
    queue = speakDictationQueue(pieces, {
      lang: dict.value.ttsLang,
      rate: rate.value,
      from: ttsIndex.value,
      onIndex: i => (ttsIndex.value = i),
      onEnd: (finished) => {
        queue = null
        if (finished) {
          wholeState.value = 'idle'
          ttsIndex.value = 0
        }
      }
    })
  } else {
    const m = media.value
    if (m) m.play(fresh || (m.length && m.now >= m.length - 0.2) ? 0 : m.now, Infinity, rate.value)
  }
}
function wholeEnded() {
  playing.value = null
  if (whole.value && wholeState.value === 'playing') {
    wholeState.value = 'idle'
    media.value?.seek(0)
  }
}
/** For the computer voice: go `by` pieces back or on, and carry on if it was speaking. */
function stepTts(by: number) {
  const wasPlaying = wholeState.value === 'playing'
  stop()
  ttsIndex.value = Math.min(Math.max(0, ttsIndex.value + by), Math.max(0, dict.value.segments.length - 1))
  if (wholeState.value === 'idle') wholeState.value = 'paused'
  if (wasPlaying) startWhole()
}
/** Back a little: 5 seconds, or for the computer voice the piece before. */
function back() {
  if (!free.value) return
  if (isTts.value) return stepTts(-1)
  seekTo((media.value?.now ?? 0) - 5)
}
/** On a little: 5 seconds, or for the computer voice the next piece. */
function forward() {
  if (!free.value) return
  if (isTts.value) return stepTts(1)
  seekTo((media.value?.now ?? 0) + 5)
}
function seekTo(sec: number) {
  if (!free.value || !media.value) return
  const wasPlaying = wholeState.value === 'playing'
  media.value.seek(Math.max(0, sec))
  if (wholeState.value === 'idle') wholeState.value = 'paused'
  if (wasPlaying) media.value.play(Math.max(0, sec), Infinity, rate.value)
}
/**
 * Where the seek bar's thumb is while it is being dragged. The bar otherwise follows the playback
 * position, which moves every tick while playing and would pull the thumb back from under the
 * finger; the seek happens on release.
 */
const scrub = ref<number | null>(null)
function endScrub(e: Event) {
  const sec = Number((e.target as HTMLInputElement).value)
  scrub.value = null
  if (Number.isFinite(sec)) seekTo(sec)
}
const position = computed(() => (isTts.value ? ttsIndex.value : media.value?.now ?? 0))
const length = computed(() => (isTts.value ? dict.value.segments.length : media.value?.length ?? 0))
const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`
onBeforeUnmount(() => {
  queue?.stop()
  stopDictationVoice()
})

const scriptOf = (segId: string) => result.value?.script.find(s => s.id === segId)?.text ?? ''
const gapIds = computed(() => dict.value.segments.flatMap(s => (s.parts ?? []).filter(p => p.t === 'gap').map(p => (p as { id: string }).id)))
const gapNo = computed(() => new Map(gapIds.value.map((g, i) => [g, i + 1])))
const toFill = computed(() => (dict.value.mode === 'GAPS' ? gapIds.value : dict.value.segments.map(s => s.id)))
const empty = computed(() => toFill.value.filter(k => !(answers.value[k] ?? '').trim()).length)
/** Whether a segment can be played on its own: in review, if it has its times or is read by the voice. */
const playableAlone = (seg: PlayerSegment) => !whole.value || (!!result.value && (isTts.value || seg.end > seg.start))

// ---- Kept on this device until checked ----
const keepKey = `dictation:${id}`
const restored = ref(false)
onMounted(() => {
  try {
    const kept = JSON.parse(localStorage.getItem(keepKey) ?? 'null') as { answers?: Record<string, string>, plays?: Record<string, number>, listens?: number } | null
    if (kept?.answers && Object.values(kept.answers).some(v => v?.trim())) {
      answers.value = kept.answers
      plays.value = kept.plays ?? {}
      listens.value = kept.listens ?? 0
      restored.value = true
    }
  } catch {
    // Nothing kept, or not readable: start afresh.
  }
})
let keepTimer: ReturnType<typeof setTimeout> | undefined
watch([answers, plays, listens], () => {
  if (result.value) return
  clearTimeout(keepTimer)
  keepTimer = setTimeout(() => {
    try {
      localStorage.setItem(keepKey, JSON.stringify({ answers: answers.value, plays: plays.value, listens: listens.value, at: Date.now() }))
    } catch {
      // Storage full or blocked: the answers are still on the page.
    }
  }, 400)
}, { deep: true })
function forget() {
  clearTimeout(keepTimer)
  try {
    localStorage.removeItem(keepKey)
  } catch {
    // Blocked storage: nothing to forget.
  }
}

const checking = ref(false)
async function check() {
  if (checking.value || result.value) return
  stop()
  wholeState.value = 'idle'
  checking.value = true
  try {
    result.value = await $fetch<CheckResult>(`/api/dictations/${id}/check`, { method: 'POST', body: { answers: answers.value } })
    forget()
    restored.value = false
    if (result.value.xp) toast.add({ title: t('dictation.xp', { n: result.value.xp }), icon: 'i-lucide-zap', color: 'success' })
    await nextTick()
    document.getElementById('dictation-result')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  } catch (e) {
    toast.add({ title: t('dictation.notChecked'), description: errorMessage(e), color: 'error' })
  } finally {
    checking.value = false
  }
}
function again() {
  stop()
  answers.value = {}
  plays.value = {}
  listens.value = 0
  wholeState.value = 'idle'
  ttsIndex.value = 0
  media.value?.seek(0)
  result.value = null
  restored.value = false
  forget()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

/** Enter in a blank goes to the next one. */
function nextGap(gid: string) {
  const i = gapIds.value.indexOf(gid)
  const next = gapIds.value[i + 1]
  if (next) document.querySelector<HTMLInputElement>(`[data-gap="${next}"]`)?.focus()
}
const gapWidth = (words: number) => `${Math.max(6, words * 7)}ch`
const verdict = computed(() => {
  const p = result.value?.percent ?? 0
  return p >= 90 ? t('dictation.verdictGreat') : p >= 60 ? t('dictation.verdictGood') : t('dictation.verdictKeep')
})
const rightCount = computed(() => {
  const r = result.value
  if (!r) return 0
  return r.gaps ? Object.values(r.gaps).filter(g => g.right).length : Object.values(r.segments ?? {}).filter(s => s.exact).length
})
const how = computed(() => {
  if (whole.value) return dict.value.mode === 'GAPS' ? t('dictation.howWholeGaps') : t('dictation.howWholeFull')
  return dict.value.mode === 'GAPS' ? t('dictation.howGaps') : t('dictation.howFull')
})
/** The segment being read by the computer voice, played through. */
const reading = (si: number) => whole.value && isTts.value && wholeState.value !== 'idle' && ttsIndex.value === si
</script>

<template>
  <AppPage
    :title="dict.title"
    :icon="CONTENT_META.DICTATION.icon"
  >
    <template #actions>
      <UButton
        v-if="dict.editable"
        :label="t('discover.openInStudio')"
        icon="i-lucide-pencil"
        color="neutral"
        variant="ghost"
        :to="editorPath('DICTATION', dict.id)"
      />
      <UButton
        :label="t('discover.nav')"
        icon="i-lucide-compass"
        color="neutral"
        variant="ghost"
        to="/discover?kind=dictation"
      />
    </template>

    <div class="w-full max-w-3xl mx-auto flex flex-col gap-5">
      <!-- What it is -->
      <div class="flex flex-col gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <UBadge
            :label="dict.mode === 'GAPS' ? t('dictation.modeGaps') : t('dictation.modeFull')"
            :icon="dict.mode === 'GAPS' ? 'i-lucide-text-cursor-input' : 'i-lucide-pen-line'"
            color="warning"
            variant="soft"
          />
          <UBadge
            v-if="whole"
            :label="t('dictation.playbackWhole')"
            icon="i-lucide-audio-lines"
            color="neutral"
            variant="subtle"
          />
          <UBadge
            :label="dict.level"
            color="neutral"
            variant="subtle"
          />
          <UBadge
            v-if="dict.category"
            :label="dict.category"
            color="neutral"
            variant="subtle"
          />
          <span class="text-xs text-muted ms-1">{{ dict.author || 'Mockmee' }}</span>
          <span
            v-if="dict.best != null"
            class="ms-auto text-xs font-bold text-toned"
            data-testid="dictation-best"
          >{{ t('dictation.best', { n: dict.best }) }}</span>
        </div>
        <p
          v-if="dict.description"
          class="text-sm text-toned"
        >
          {{ dict.description }}
        </p>
        <p class="text-sm text-muted">
          {{ how }}
        </p>
      </div>

      <UEmpty
        v-if="!dict.ready || !dict.segments.length"
        icon="i-lucide-audio-lines"
        :title="t('dictation.notReadyTitle')"
        :description="dict.editable ? t('dictation.notReadyOwner') : t('dictation.notReadyText')"
        :actions="dict.editable ? [{ label: t('discover.openInStudio'), icon: 'i-lucide-pencil', to: editorPath('DICTATION', dict.id) }] : []"
      />

      <template v-else>
        <!-- The recording -->
        <div class="sticky top-0 z-10 -mx-1 px-1 py-2 bg-default/95 backdrop-blur-sm flex flex-col gap-3">
          <LmsSegmentMedia
            v-if="!isTts"
            ref="media"
            :src="dict.mediaUrl"
            :youtube-url="dict.youtubeUrl"
            :audio-only="dict.audioOnly"
            @ended="wholeEnded"
          />

          <!-- Played through: one bar for the whole recording -->
          <div
            v-if="whole"
            class="flex flex-wrap items-center gap-x-2 sm:gap-x-3 gap-y-2.5 rounded-xl ring-1 ring-default bg-elevated/40 p-3 sm:p-2.5"
            data-testid="dictation-whole"
          >
            <div class="order-2 sm:order-none w-full sm:w-auto flex items-center justify-center sm:justify-start gap-3 sm:gap-2">
              <UButton
                v-if="free"
                icon="i-lucide-rotate-ccw"
                :label="isTts ? undefined : '5s'"
                color="neutral"
                variant="ghost"
                size="md"
                :aria-label="isTts ? t('dictation.backLine') : t('dictation.back5')"
                :disabled="isTts ? position === 0 : wholeState === 'idle' && position === 0"
                data-testid="dictation-back"
                @click="back"
              />
              <button
                type="button"
                class="grid place-items-center size-12 sm:size-11 rounded-full bg-primary text-inverted shrink-0 cursor-pointer hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                :disabled="!canStart"
                :aria-label="wholeState === 'playing' ? t('dictation.pause') : wholeState === 'paused' ? t('dictation.resume') : t('dictation.playRecording')"
                data-testid="dictation-whole-play"
                @click="startWhole"
              >
                <UIcon
                  :name="wholeState === 'playing' ? 'i-lucide-pause' : 'i-lucide-play'"
                  class="size-5"
                />
              </button>
              <UButton
                v-if="free"
                icon="i-lucide-rotate-cw"
                :label="isTts ? undefined : '5s'"
                trailing
                color="neutral"
                variant="ghost"
                size="md"
                :aria-label="isTts ? t('dictation.forwardLine') : t('dictation.forward5')"
                :disabled="isTts ? position >= length - 1 : !length || position >= length - 0.5"
                data-testid="dictation-forward"
                @click="forward"
              />
            </div>
            <!-- On a phone the bar takes a row of its own, above the buttons. -->
            <div class="order-1 sm:order-none basis-full sm:basis-auto flex-1 sm:min-w-40 flex items-center gap-2.5">
              <span class="text-xs font-bold tabular-nums text-muted w-10 text-end">
                {{ isTts ? `${Math.min(position + 1, length)}` : fmt(scrub ?? position) }}
              </span>
              <input
                v-if="!isTts && free && length"
                type="range"
                min="0"
                :max="length"
                step="0.5"
                :value="scrub ?? position"
                class="flex-1 min-w-0 h-6 accent-(--ui-primary) cursor-pointer touch-pan-y"
                :aria-label="t('dictation.position')"
                data-testid="dictation-seek"
                @input="scrub = Number(($event.target as HTMLInputElement).value)"
                @change="endScrub"
                @blur="scrub = null"
              >
              <div
                v-else
                class="flex-1 h-1.5 rounded-full bg-accented overflow-hidden"
                role="progressbar"
                :aria-valuenow="Math.round(position)"
                :aria-valuemax="Math.round(length)"
              >
                <div
                  class="h-full bg-primary transition-[width] duration-300"
                  :style="{ width: `${length ? Math.min(100, ((isTts ? position + (wholeState === 'idle' ? 0 : 1) : position) / length) * 100) : 0}%` }"
                />
              </div>
              <span class="text-xs font-bold tabular-nums text-muted w-10">
                {{ isTts ? length : (length ? fmt(length) : '–:––') }}
              </span>
            </div>
            <LmsSpeedSlider
              v-model="rate"
              wide
              class="order-3 sm:order-none"
            />
            <span
              class="order-4 sm:order-none basis-full sm:basis-auto text-xs font-bold"
              :class="listensLeft === 0 && wholeState === 'idle' && !result ? 'text-error' : 'text-muted'"
              data-testid="dictation-listens"
            >
              <template v-if="result">{{ t('dictation.listenFreely') }}</template>
              <template v-else-if="listensLeft == null">{{ t('dictation.listensAny') }}</template>
              <template v-else>{{ t('dictation.listensLeft', { n: listensLeft }, listensLeft) }}</template>
            </span>
          </div>

          <!-- Segment by segment -->
          <div
            v-else
            class="flex flex-wrap items-center gap-2"
          >
            <UButton
              :label="playing === 'all' ? t('dictation.stop') : t('dictation.playAll')"
              :icon="playing === 'all' ? 'i-lucide-square' : 'i-lucide-play'"
              size="sm"
              :disabled="!result && !allLeft && playing !== 'all'"
              data-testid="dictation-play-all"
              @click="playAll"
            />
            <LmsSpeedSlider v-model="rate" />
            <span class="ms-auto text-xs font-bold text-muted">
              {{ dict.maxPlays ? t('dictation.playsEach', { n: dict.maxPlays }, dict.maxPlays) : t('dictation.playsAny') }}
            </span>
          </div>
        </div>

        <UAlert
          v-if="restored && !result"
          :title="t('dictation.restored')"
          icon="i-lucide-history"
          color="info"
          variant="subtle"
          close
          data-testid="dictation-restored"
          @update:open="restored = false"
        />

        <!-- The mark -->
        <section
          v-if="result"
          id="dictation-result"
          class="rounded-[var(--card-radius)] ring-1 ring-default bg-elevated/40 p-4 flex flex-wrap items-center gap-4"
          data-testid="dictation-result"
        >
          <div
            class="grid place-items-center size-20 rounded-full ring-8 font-black text-2xl tabular-nums"
            :class="result.percent >= 90 ? 'ring-success/25 text-success' : result.percent >= 60 ? 'ring-warning/25 text-warning' : 'ring-error/20 text-error'"
          >
            {{ result.percent }}%
          </div>
          <div class="flex-1 min-w-48">
            <p class="font-extrabold text-highlighted text-lg">
              {{ verdict }}
            </p>
            <p class="text-sm text-muted">
              {{ dict.mode === 'GAPS'
                ? t('dictation.gapsRight', { n: rightCount, total: gapIds.length })
                : t('dictation.segmentsExact', { n: rightCount, total: dict.segments.length }) }}
              · {{ t('dictation.best', { n: result.best }) }}
            </p>
          </div>
          <UButton
            :label="t('dictation.again')"
            icon="i-lucide-rotate-ccw"
            data-testid="dictation-again"
            @click="again"
          />
        </section>

        <!-- FULL: each segment typed out -->
        <div
          v-if="dict.mode === 'FULL'"
          class="flex flex-col gap-3"
        >
          <template
            v-for="(seg, si) in dict.segments"
            :key="seg.id"
          >
            <h3
              v-if="seg.heading"
              class="mt-2 text-sm font-extrabold uppercase tracking-wider text-muted"
              data-testid="dictation-heading"
            >
              {{ seg.heading }}
            </h3>
            <article
              class="rounded-xl ring-1 p-3.5 flex flex-col gap-2.5 transition-colors"
              :class="result?.segments?.[seg.id]
                ? (result.segments[seg.id]!.exact ? 'ring-success/50 bg-success/5' : 'ring-warning/50 bg-warning/5')
                : reading(si) ? 'ring-primary/60 bg-primary/5' : 'ring-default bg-default'"
              data-testid="dictation-row"
            >
              <div class="flex items-center gap-3">
                <button
                  v-if="playableAlone(seg)"
                  type="button"
                  class="grid place-items-center size-10 rounded-lg bg-primary text-inverted cursor-pointer hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  :disabled="!result && left(seg.id) === 0"
                  :aria-label="playing === seg.id ? t('dictation.stop') : t('dictation.playSegment', { n: si + 1 })"
                  :data-testid="`dictation-play-${si}`"
                  @click="play(seg)"
                >
                  <UIcon
                    :name="playing === seg.id ? 'i-lucide-volume-2' : 'i-lucide-play'"
                    class="size-5"
                  />
                </button>
                <p class="text-sm font-extrabold text-highlighted">
                  <template v-if="seg.speaker">
                    {{ seg.speaker }}
                  </template>
                  <template v-else>
                    {{ t('dictation.segmentN', { n: si + 1 }) }}
                  </template>
                </p>
                <span
                  v-if="!result && !whole && left(seg.id) != null"
                  class="ms-auto text-xs font-bold tabular-nums"
                  :class="left(seg.id) ? 'text-muted' : 'text-error'"
                >{{ t('dictation.playsLeft', { n: left(seg.id) }, left(seg.id)!) }}</span>
                <span
                  v-else-if="result?.segments?.[seg.id]"
                  class="ms-auto text-sm font-extrabold tabular-nums"
                  :class="result.segments[seg.id]!.exact ? 'text-success' : 'text-warning'"
                >{{ Math.round(result.segments[seg.id]!.accuracy * 100) }}%</span>
              </div>
              <UTextarea
                v-model="answers[seg.id]"
                :disabled="!!result"
                :rows="1"
                autoresize
                :placeholder="t('dictation.typeWhatYouHear')"
                class="w-full"
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
                :data-testid="`dictation-input-${si}`"
              />
              <template v-if="result?.segments?.[seg.id]">
                <div class="flex flex-wrap gap-1.5 text-sm">
                  <span
                    v-for="(dw, di) in result.segments[seg.id]!.diff"
                    :key="di"
                    class="px-1.5 py-0.5 rounded-md font-bold"
                    :class="dw.status === 'match'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : dw.status === 'missing'
                        ? 'bg-amber-100 text-amber-900 underline decoration-dotted dark:bg-amber-950/50 dark:text-amber-200'
                        : 'bg-rose-100 text-rose-800 line-through dark:bg-rose-950/50 dark:text-rose-300'"
                    :title="dw.status === 'missing' ? t('dictation.missed') : dw.status === 'extra' ? t('dictation.extra') : undefined"
                  >{{ dw.word }}</span>
                </div>
                <p class="text-sm text-toned">
                  <UIcon
                    name="i-lucide-check"
                    class="size-4 align-[-3px] text-success me-1"
                  />{{ result.segments[seg.id]!.expected }}
                </p>
              </template>
            </article>
          </template>
          <p
            v-if="result"
            class="text-xs text-muted flex flex-wrap gap-x-4 gap-y-1"
          >
            <span><span class="inline-block size-2.5 rounded-sm bg-emerald-400 me-1" />{{ t('dictation.legendRight') }}</span>
            <span><span class="inline-block size-2.5 rounded-sm bg-amber-400 me-1" />{{ t('dictation.missed') }}</span>
            <span><span class="inline-block size-2.5 rounded-sm bg-rose-400 me-1" />{{ t('dictation.extra') }}</span>
          </p>
        </div>

        <!-- GAPS: the script with its numbered blanks -->
        <div
          v-else
          class="rounded-[var(--card-radius)] ring-1 ring-default bg-default"
          :class="whole ? 'px-4 sm:px-6 py-3' : 'divide-y divide-default'"
          data-testid="dictation-script"
        >
          <template
            v-for="(seg, si) in dict.segments"
            :key="seg.id"
          >
            <h3
              v-if="seg.heading"
              class="text-sm font-extrabold uppercase tracking-wider text-muted"
              :class="whole ? 'pt-4 pb-1 first:pt-1' : 'px-3 pt-3 pb-1 border-0'"
              data-testid="dictation-heading"
            >
              {{ seg.heading }}
            </h3>
            <div
              class="flex items-start gap-3 transition-colors"
              :class="[whole ? 'py-1.5 -mx-2 px-2 rounded-lg' : 'p-3', reading(si) ? 'bg-primary/8' : '']"
              data-testid="dictation-row"
            >
              <button
                v-if="playableAlone(seg)"
                type="button"
                class="mt-1 grid place-items-center size-9 shrink-0 rounded-lg bg-primary/10 text-primary cursor-pointer hover:bg-primary/20 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                :disabled="!result && !whole && left(seg.id) === 0"
                :aria-label="playing === seg.id ? t('dictation.stop') : t('dictation.playSegment', { n: si + 1 })"
                :title="!result && !whole && left(seg.id) != null ? t('dictation.playsLeft', { n: left(seg.id) }, left(seg.id)!) : undefined"
                :data-testid="`dictation-play-${si}`"
                @click="play(seg)"
              >
                <UIcon
                  :name="playing === seg.id ? 'i-lucide-volume-2' : 'i-lucide-play'"
                  class="size-4"
                />
              </button>
              <p class="flex-1 text-base leading-[2.6] text-default">
                <strong
                  v-if="seg.speaker"
                  class="font-extrabold text-highlighted me-1"
                >{{ seg.speaker }}:</strong>
                <template
                  v-for="(p, pi) in seg.parts ?? []"
                  :key="pi"
                >
                  <span v-if="p.t === 'text'">{{ p.s }}</span>
                  <span
                    v-else
                    class="whitespace-nowrap"
                  >
                    <span
                      class="text-[11px] font-extrabold text-primary tabular-nums align-[2px] ms-0.5"
                      aria-hidden="true"
                    >({{ gapNo.get(p.id) }})</span>
                    <template v-if="result?.gaps?.[p.id]">
                      <span
                        v-if="result.gaps[p.id]!.right"
                        class="inline-block rounded-md bg-success/15 text-success font-bold px-1.5 leading-7"
                        data-testid="gap-right"
                      >{{ result.gaps[p.id]!.given }}</span>
                      <span
                        v-else
                        class="inline-flex items-baseline gap-1 rounded-md bg-error/10 px-1.5 leading-7"
                        data-testid="gap-wrong"
                      >
                        <span
                          v-if="result.gaps[p.id]!.given"
                          class="text-error line-through"
                        >{{ result.gaps[p.id]!.given }}</span>
                        <span class="font-bold text-success">{{ result.gaps[p.id]!.answer }}</span>
                      </span>
                    </template>
                    <input
                      v-else
                      v-model="answers[p.id]"
                      type="text"
                      :data-gap="p.id"
                      :style="{ width: gapWidth(p.words) }"
                      class="mx-0.5 rounded-md border-0 border-b-2 border-primary/60 bg-primary/5 px-1.5 py-0.5 text-base font-semibold text-highlighted leading-6 align-baseline focus:outline-none focus:border-primary focus:bg-primary/10"
                      :aria-label="t('dictation.blankN', { n: gapNo.get(p.id) })"
                      autocomplete="off"
                      autocapitalize="off"
                      spellcheck="false"
                      data-testid="gap-input"
                      @keydown.enter.prevent="nextGap(p.id)"
                    >
                  </span>
                </template>
              </p>
            </div>
          </template>
        </div>

        <div
          v-if="!result"
          class="flex flex-wrap items-center justify-end gap-3 pb-6"
        >
          <span class="me-auto text-xs text-dimmed inline-flex items-center gap-1">
            <UIcon
              name="i-lucide-hard-drive-download"
              class="size-3.5"
            />{{ t('dictation.keptHere') }}
          </span>
          <span
            v-if="empty"
            class="text-sm text-muted"
          >{{ t('dictation.emptyLeft', { n: empty }, empty) }}</span>
          <UButton
            :label="t('dictation.check')"
            icon="i-lucide-check-check"
            size="lg"
            :loading="checking"
            :disabled="empty === toFill.length"
            data-testid="dictation-check"
            @click="check"
          />
        </div>
      </template>
    </div>
  </AppPage>
</template>
