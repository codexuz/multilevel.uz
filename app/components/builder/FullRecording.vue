<script setup lang="ts">
import type { Cue } from '#shared/utils/full-recording'
import { parseCues } from '#shared/utils/full-recording'

/**
 * The Listening section's full recording, when its parts have no recording of their own
 * (server/utils/full-recording.ts): transcribe it once, let the AI find where each part starts, check
 * and move the places on a timeline (drag a marker, set it to the moment playing, hear around it),
 * then confirm them, so students can play, follow and practise a part on its own; and write every
 * part's answer explanations from its stretch of the transcript in one go.
 */
const props = defineProps<{ testId: string }>()
const emit = defineEmits<{ changed: [] }>()

interface PartRow {
  itemId: string
  partId: string
  partNumber: number
  title: string | null
  from: number | null
  to: number | null
  ownAudio: boolean
  ownTranscript: boolean
  start: number | null
  end: number | null
  cutStatus: 'SUGGESTED' | 'CONFIRMED' | null
  total: number
  explained: number
}
interface RecordingJob {
  kind: 'TRANSCRIBE' | 'EXPLAIN' | 'ALL'
  status: 'RUNNING' | 'DONE' | 'FAILED'
  step: 'TRANSCRIBE' | 'CUTS' | 'EXPLAIN' | null
  done: number
  total: number
  error?: string | null
  cutsBy?: 'AI' | 'ANNOUNCEMENTS' | 'SHARE' | null
  finishedAt?: string | null
}
interface RecordingState {
  sectionId: string
  audioUrl: string | null
  transcriptUrl: string | null
  durationSeconds: number | null
  job: RecordingJob | null
  parts: PartRow[]
  canTranscribe: boolean
  canExplain: boolean
}

const toast = useToast()
const { confirm } = useDialogs()
const url = computed(() => `/api/admin/tests/${props.testId}/recording`)
const { data: state, refresh } = useFetch<RecordingState>(url, { key: `recording:${props.testId}`, server: false, lazy: true })

const running = computed(() => state.value?.job?.status === 'RUNNING')
let poll: ReturnType<typeof setInterval> | undefined
watch(running, (on, was) => {
  clearInterval(poll)
  if (on) poll = setInterval(() => refresh(), 2500)
  else if (was) {
    emit('changed')
    const job = state.value?.job
    if (job?.status === 'DONE') toast.add({ title: job.kind === 'EXPLAIN' ? 'Explanations written' : 'Parts found — check them and confirm', color: 'success' })
  }
}, { immediate: true })
onBeforeUnmount(() => clearInterval(poll))

/** The parts heard only in the full recording, in order: the ones placed on the timeline. */
const cutParts = computed(() => (state.value?.parts ?? []).filter(p => !p.ownAudio).sort((a, b) => a.partNumber - b.partNumber))

// ─── The recording ───────────────────────────────────────────────────────────
const audio = ref<HTMLAudioElement>()
const duration = ref(0)
const now = ref(0)
const playing = ref(false)
let stopAt: number | null = null
const total = computed(() => duration.value || state.value?.durationSeconds || Math.max(0, ...cuts.value.map(c => c.end)) || 0)

function onTime() {
  now.value = audio.value?.currentTime ?? 0
  if (stopAt != null && now.value >= stopAt) {
    audio.value?.pause()
    stopAt = null
  }
}
function playFrom(t: number, seconds?: number) {
  if (!audio.value) return
  audio.value.currentTime = Math.max(0, t)
  stopAt = seconds ? t + seconds : null
  audio.value.play().catch(() => {})
}
function toggle() {
  if (!audio.value) return
  stopAt = null
  if (playing.value) audio.value.pause()
  else audio.value.play().catch(() => {})
}
function seekTo(t: number) {
  if (!audio.value) return
  audio.value.currentTime = Math.max(0, Math.min(total.value, t))
  now.value = audio.value.currentTime
}

// ─── The transcript (each part's opening words) ──────────────────────────────
const cues = ref<Cue[]>([])
watch(() => state.value?.transcriptUrl, async (u) => {
  cues.value = []
  if (!u) return
  try {
    cues.value = parseCues(await $fetch<string>(mediaUrl(u)!, { responseType: 'text' }))
  } catch { /* the lines are only a help */ }
}, { immediate: true })
const lineAt = (t: number) => cues.value.find(c => c.end > t + 0.3)?.text ?? ''

// ─── The places being edited ─────────────────────────────────────────────────
interface Cut { itemId: string, start: number, end: number }
const cuts = ref<Cut[]>([])
const dirty = ref(false)

function resetCuts() {
  cuts.value = cutParts.value
    .filter(p => p.start != null && p.end != null)
    .map(p => ({ itemId: p.itemId, start: p.start!, end: p.end! }))
  if (cuts.value.length !== cutParts.value.length) cuts.value = []
  dirty.value = false
}
watch(() => cutParts.value.map(p => `${p.itemId}:${p.start}:${p.end}:${p.cutStatus}`).join('|'), () => {
  if (!dirty.value) resetCuts()
}, { immediate: true })

/** Places the parts by their share of the questions, for a teacher who sets them by ear. */
function placeEvenly() {
  const len = total.value
  if (!len) return toast.add({ title: 'Play the recording once so its length is known', color: 'warning' })
  const weights = cutParts.value.map(p => Math.max(1, (p.to ?? 0) - (p.from ?? 0) + 1))
  const sum = weights.reduce((a, b) => a + b, 0)
  let at = 0
  cuts.value = cutParts.value.map((p, i) => {
    const start = at
    at += (len * weights[i]!) / sum
    return { itemId: p.itemId, start: round(start), end: round(i === cutParts.value.length - 1 ? len : at) }
  })
  dirty.value = true
}

const round = (t: number) => Math.round(t * 10) / 10
const fmt = (t: number) => {
  if (!Number.isFinite(t) || t < 0) return '0:00.0'
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`
}
/** "1:05.3", "65.3" or "1:05" back to seconds; null when it is not a time. */
function parseTime(v: string): number | null {
  const m = v.trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/)
  if (!m) return null
  return round(Number(m[1] ?? 0) * 60 + Number(m[2]))
}

/**
 * The markers: the first part's start, each boundary between two parts (one part's end is the
 * next one's start) and the last part's end.
 */
const markers = computed(() => {
  const list: { key: string, at: number, label: string }[] = []
  cuts.value.forEach((c, i) => {
    const n = cutParts.value[i]?.partNumber
    list.push({ key: `s${i}`, at: c.start, label: i === 0 ? `Part ${n} starts` : `Part ${n} starts` })
    if (i === cuts.value.length - 1) list.push({ key: `e${i}`, at: c.end, label: `Part ${n} ends` })
  })
  return list
})

/** Moves marker `key` to `t`, keeping the parts in order and joined. */
function moveMarker(key: string, t: number) {
  const i = Number(key.slice(1))
  const c = cuts.value[i]
  if (!c) return
  const min = 1
  if (key[0] === 's') {
    const lo = i > 0 ? cuts.value[i - 1]!.start + min : 0
    const hi = c.end - min
    const at = round(Math.max(lo, Math.min(hi, t)))
    c.start = at
    if (i > 0) cuts.value[i - 1]!.end = at
  } else {
    c.end = round(Math.max(c.start + min, Math.min(total.value || t, t)))
  }
  dirty.value = true
}

function setStartNow(i: number) {
  moveMarker(`s${i}`, now.value)
}
function setEndNow(i: number) {
  if (i < cuts.value.length - 1) moveMarker(`s${i + 1}`, now.value)
  else moveMarker(`e${i}`, now.value)
}
function typed(i: number, which: 'start' | 'end', v: string) {
  const t = parseTime(v)
  if (t == null) return
  if (which === 'start') moveMarker(`s${i}`, t)
  else if (i < cuts.value.length - 1) moveMarker(`s${i + 1}`, t)
  else moveMarker(`e${i}`, t)
}

// Dragging a marker along the track.
const track = ref<HTMLElement>()
const dragging = ref<string | null>(null)
const pct = (t: number) => (total.value ? `${Math.max(0, Math.min(100, (t / total.value) * 100))}%` : '0%')
function timeAt(clientX: number) {
  const r = track.value?.getBoundingClientRect()
  if (!r || !total.value) return 0
  return Math.max(0, Math.min(total.value, ((clientX - r.left) / r.width) * total.value))
}
function startDrag(key: string, e: PointerEvent) {
  dragging.value = key
  ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
}
function onDrag(e: PointerEvent) {
  if (dragging.value) moveMarker(dragging.value, timeAt(e.clientX))
}
function endDrag() {
  dragging.value = null
}
function onTrackClick(e: MouseEvent) {
  if (!dragging.value) seekTo(timeAt(e.clientX))
}
function nudge(key: string, e: KeyboardEvent) {
  const step = e.shiftKey ? 1 : 0.1
  const at = markers.value.find(m => m.key === key)?.at ?? 0
  if (e.key === 'ArrowLeft') moveMarker(key, at - step)
  else if (e.key === 'ArrowRight') moveMarker(key, at + step)
  else return
  e.preventDefault()
}

const COLORS = ['bg-primary/25', 'bg-info/25', 'bg-success/25', 'bg-warning/25', 'bg-error/20', 'bg-secondary/25']

// ─── Saving and the jobs ─────────────────────────────────────────────────────
const saving = ref(false)
async function save(confirmIt: boolean) {
  saving.value = true
  try {
    state.value = await $fetch<RecordingState>(`${url.value}/cuts`, { method: 'PUT', body: { cuts: cuts.value, confirm: confirmIt } })
    dirty.value = false
    resetCuts()
    emit('changed')
    toast.add({ title: confirmIt ? 'Parts confirmed — students can now play each part on its own' : 'Saved as suggested', color: 'success' })
  } catch (e) {
    toast.add({ title: 'Not saved', description: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

async function startJob(kind: RecordingJob['kind'], overwrite = false) {
  if (overwrite && !(await confirm({ title: 'Rewrite every explanation?', description: 'The AI writes all the explanations again, replacing the ones there now (yours included).', confirmLabel: 'Rewrite', color: 'warning' }))) return
  if (kind !== 'EXPLAIN' && state.value?.transcriptUrl && !(await confirm({ title: 'Transcribe again?', description: 'The recording is transcribed again and the parts not yet confirmed are found again.', confirmLabel: 'Transcribe' }))) return
  try {
    state.value = await $fetch<RecordingState>(`${url.value}/job`, { method: 'POST', body: { kind, overwrite } })
  } catch (e) {
    toast.add({ title: 'Could not start', description: errorMessage(e), color: 'error' })
  }
}

const stepText = computed(() => {
  const job = state.value?.job
  if (!job || job.status !== 'RUNNING') return ''
  if (job.step === 'TRANSCRIBE') return 'Transcribing the recording… (a few minutes for a whole test)'
  if (job.step === 'CUTS') return 'Finding where each part starts…'
  const n = job.kind === 'ALL' ? job.done - 2 : job.done
  const part = cutParts.value[n] ?? state.value?.parts[n]
  return `Writing the explanations${part ? ` — Part ${part.partNumber}` : ''}…`
})
const cutsByText = computed(() => ({ AI: 'found by the AI', ANNOUNCEMENTS: 'found from the “Part …” announcements', SHARE: 'shared out by questions — check them by ear' })[state.value?.job?.cutsBy ?? 'AI'] ?? '')
const allConfirmed = computed(() => cutParts.value.length > 0 && cutParts.value.every(p => p.cutStatus === 'CONFIRMED'))
const someSuggested = computed(() => cutParts.value.some(p => p.cutStatus === 'SUGGESTED'))
const explainedTotal = computed(() => (state.value?.parts ?? []).reduce((a, p) => ({ done: a.done + p.explained, all: a.all + p.total }), { done: 0, all: 0 }))

const moreItems = computed(() => [[
  { label: 'Only transcribe and find the parts', icon: 'i-lucide-audio-lines', disabled: !state.value?.canTranscribe, onSelect: () => startJob('TRANSCRIBE') },
  { label: 'Explain the questions still without one', icon: 'i-lucide-lightbulb', disabled: !state.value?.canExplain, onSelect: () => startJob('EXPLAIN') },
  { label: 'Rewrite every explanation', icon: 'i-lucide-refresh-cw', disabled: !state.value?.canExplain, onSelect: () => startJob('EXPLAIN', true) }
], [
  { label: 'Place the parts by their questions', icon: 'i-lucide-ruler', onSelect: placeEvenly }
]])
</script>

<template>
  <div
    v-if="state && state.audioUrl && cutParts.length"
    class="border-t border-default px-4 py-4 space-y-4 bg-elevated/30"
    data-testid="full-recording"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="font-semibold text-highlighted flex items-center gap-2">
          <UIcon
            name="i-lucide-audio-waveform"
            class="size-4 text-primary"
          />
          Parts in the full recording
          <UBadge
            v-if="allConfirmed"
            label="Confirmed"
            color="success"
            variant="subtle"
            size="sm"
          />
          <UBadge
            v-else-if="someSuggested"
            label="Check and confirm"
            color="warning"
            variant="subtle"
            size="sm"
          />
        </p>
        <p class="text-xs text-muted mt-0.5 max-w-2xl">
          These parts have no recording of their own. Once their places are confirmed, students can practise a part on its own, follow its transcript in the review and hear the line each answer comes from.
        </p>
      </div>
      <div class="flex items-center gap-1.5">
        <UButton
          :label="state.transcriptUrl ? 'Transcribe & explain again' : 'Transcribe & explain the whole test'"
          icon="i-lucide-sparkles"
          size="sm"
          :loading="running"
          :disabled="running || !state.canTranscribe || !state.canExplain"
          data-testid="recording-all"
          @click="startJob('ALL')"
        />
        <UDropdownMenu
          :items="moreItems"
          :content="{ align: 'end' }"
        >
          <UButton
            icon="i-lucide-ellipsis"
            size="sm"
            color="neutral"
            variant="outline"
            square
            :disabled="running"
            aria-label="More"
          />
        </UDropdownMenu>
      </div>
    </div>

    <UAlert
      v-if="!state.canTranscribe"
      icon="i-lucide-info"
      color="neutral"
      variant="subtle"
      title="Transcription is not set up on this site"
      description="You can still place the parts by ear: play the recording and set each part’s start."
    />

    <div
      v-if="running"
      class="space-y-1.5"
      data-testid="recording-progress"
    >
      <div class="flex items-center justify-between text-xs">
        <span class="text-toned">{{ stepText }}</span>
        <span class="text-muted tabular-nums">{{ state.job!.done }} / {{ state.job!.total }}</span>
      </div>
      <UProgress
        :model-value="state.job!.done"
        :max="state.job!.total"
        size="sm"
      />
    </div>
    <UAlert
      v-else-if="state.job?.status === 'FAILED'"
      icon="i-lucide-triangle-alert"
      color="error"
      variant="subtle"
      title="The last job did not finish"
      :description="state.job.error || undefined"
    />

    <!-- The recording and its timeline -->
    <div class="rounded-lg border border-default bg-default p-3 space-y-2">
      <audio
        ref="audio"
        :src="mediaUrl(state.audioUrl) || undefined"
        preload="metadata"
        class="hidden"
        @loadedmetadata="duration = audio?.duration || 0"
        @timeupdate="onTime"
        @play="playing = true"
        @pause="playing = false"
        @ended="playing = false"
      />
      <div class="flex items-center gap-2">
        <UButton
          :icon="playing ? 'i-lucide-pause' : 'i-lucide-play'"
          :aria-label="playing ? 'Pause' : 'Play'"
          size="sm"
          class="rounded-full"
          data-testid="recording-play"
          @click="toggle"
        />
        <UButton
          icon="i-lucide-rotate-ccw"
          aria-label="Back 5 seconds"
          size="xs"
          color="neutral"
          variant="ghost"
          square
          @click="seekTo(now - 5)"
        />
        <UButton
          icon="i-lucide-rotate-cw"
          aria-label="Forward 5 seconds"
          size="xs"
          color="neutral"
          variant="ghost"
          square
          @click="seekTo(now + 5)"
        />
        <span class="text-xs tabular-nums text-toned">{{ fmt(now) }} / {{ fmt(total) }}</span>
        <span
          v-if="cutsByText && state.job?.cutsBy && someSuggested"
          class="ms-auto text-xs text-muted"
        >Places {{ cutsByText }}</span>
      </div>

      <div
        ref="track"
        class="relative h-14 rounded-md bg-muted cursor-pointer select-none touch-none"
        data-testid="recording-track"
        @click="onTrackClick"
        @pointermove="onDrag"
        @pointerup="endDrag"
        @pointercancel="endDrag"
      >
        <div
          v-for="(c, i) in cuts"
          :key="c.itemId"
          class="absolute inset-y-0 border-x border-default/60 flex items-start px-1.5 pt-1 overflow-hidden"
          :class="COLORS[i % COLORS.length]"
          :style="{ left: pct(c.start), width: `calc(${pct(c.end)} - ${pct(c.start)})` }"
        >
          <span class="text-[11px] font-semibold text-highlighted truncate">Part {{ cutParts[i]?.partNumber }}</span>
        </div>
        <div
          class="absolute inset-y-0 w-0.5 bg-error pointer-events-none"
          :style="{ left: pct(now) }"
        />
        <button
          v-for="m in markers"
          :key="m.key"
          type="button"
          class="absolute top-0 bottom-0 -translate-x-1/2 w-4 flex justify-center group focus:outline-none"
          :class="dragging === m.key ? 'cursor-grabbing' : 'cursor-grab'"
          :style="{ left: pct(m.at) }"
          :aria-label="`${m.label} at ${fmt(m.at)} — drag, or use the arrow keys`"
          :data-marker="m.key"
          @pointerdown.stop="startDrag(m.key, $event)"
          @click.stop
          @keydown="nudge(m.key, $event)"
        >
          <span class="w-1 h-full rounded-full bg-inverted/70 group-hover:bg-primary group-focus-visible:bg-primary" />
          <span class="absolute -bottom-1 size-3 rotate-45 bg-inverted/70 group-hover:bg-primary group-focus-visible:bg-primary" />
        </button>
      </div>
      <p
        v-if="!cuts.length"
        class="text-xs text-muted"
      >
        No places yet: transcribe the recording to find them, or <UButton
          label="place the parts by their questions"
          variant="link"
          size="xs"
          class="p-0"
          @click="placeEvenly"
        /> and move them by ear.
      </p>
    </div>

    <!-- Each part -->
    <div
      v-if="cuts.length"
      class="grid gap-2"
    >
      <div
        v-for="(c, i) in cuts"
        :key="c.itemId"
        class="rounded-lg border border-default bg-default px-3 py-2.5 grid gap-2 lg:grid-cols-[minmax(0,13rem)_auto_minmax(0,1fr)_auto] lg:items-center"
        :data-testid="`recording-part-${cutParts[i]?.partNumber}`"
      >
        <div class="min-w-0">
          <p class="text-sm font-semibold flex items-center gap-1.5">
            <span
              class="inline-block size-2.5 rounded-sm"
              :class="COLORS[i % COLORS.length]"
            />
            Part {{ cutParts[i]?.partNumber }}
            <UBadge
              :label="cutParts[i]?.cutStatus === 'CONFIRMED' && !dirty ? 'Confirmed' : 'Suggested'"
              :color="cutParts[i]?.cutStatus === 'CONFIRMED' && !dirty ? 'success' : 'warning'"
              variant="subtle"
              size="xs"
            />
          </p>
          <p class="text-xs text-muted">
            <template v-if="cutParts[i]?.from">
              Questions {{ cutParts[i]?.from }}–{{ cutParts[i]?.to }} ·
            </template>
            <span :class="cutParts[i]?.explained === cutParts[i]?.total ? 'text-success' : ''">{{ cutParts[i]?.explained }}/{{ cutParts[i]?.total }} explained</span>
          </p>
        </div>

        <div class="flex items-center gap-1.5">
          <UInput
            :model-value="fmt(c.start)"
            size="xs"
            class="w-20"
            aria-label="Start"
            :ui="{ base: 'tabular-nums text-center' }"
            @change="typed(i, 'start', ($event.target as HTMLInputElement).value)"
          />
          <UTooltip text="Start here (the moment playing)">
            <UButton
              icon="i-lucide-arrow-down-to-dot"
              size="xs"
              color="neutral"
              variant="ghost"
              square
              aria-label="Set the start to the moment playing"
              @click="setStartNow(i)"
            />
          </UTooltip>
          <UTooltip text="Hear the start">
            <UButton
              icon="i-lucide-play"
              size="xs"
              color="neutral"
              variant="ghost"
              square
              aria-label="Hear the start"
              @click="playFrom(c.start, 8)"
            />
          </UTooltip>
          <span class="text-muted text-xs">→</span>
          <UInput
            :model-value="fmt(c.end)"
            size="xs"
            class="w-20"
            aria-label="End"
            :ui="{ base: 'tabular-nums text-center' }"
            @change="typed(i, 'end', ($event.target as HTMLInputElement).value)"
          />
          <UTooltip text="End here (the moment playing)">
            <UButton
              icon="i-lucide-arrow-down-to-dot"
              size="xs"
              color="neutral"
              variant="ghost"
              square
              aria-label="Set the end to the moment playing"
              @click="setEndNow(i)"
            />
          </UTooltip>
          <UTooltip text="Hear the end">
            <UButton
              icon="i-lucide-play"
              size="xs"
              color="neutral"
              variant="ghost"
              square
              aria-label="Hear the end"
              @click="playFrom(c.end - 6, 6)"
            />
          </UTooltip>
        </div>

        <p
          class="text-xs text-toned italic truncate min-w-0"
          :title="lineAt(c.start)"
        >
          <template v-if="lineAt(c.start)">
            “{{ lineAt(c.start) }}”
          </template>
        </p>

        <UButton
          label="Play part"
          icon="i-lucide-headphones"
          size="xs"
          color="neutral"
          variant="outline"
          @click="playFrom(c.start, c.end - c.start)"
        />
      </div>
    </div>

    <div
      v-if="cuts.length"
      class="flex flex-wrap items-center gap-2"
    >
      <UButton
        :label="allConfirmed && !dirty ? 'Confirmed' : 'Confirm the parts'"
        icon="i-lucide-check"
        size="sm"
        color="success"
        :disabled="saving || running || (allConfirmed && !dirty)"
        :loading="saving"
        data-testid="recording-confirm"
        @click="save(true)"
      />
      <UButton
        v-if="dirty"
        label="Save as suggested"
        size="sm"
        color="neutral"
        variant="outline"
        :disabled="saving"
        @click="save(false)"
      />
      <UButton
        v-if="dirty"
        label="Discard changes"
        size="sm"
        color="neutral"
        variant="ghost"
        @click="resetCuts"
      />
      <span class="text-xs text-muted ms-auto">
        {{ explainedTotal.done }}/{{ explainedTotal.all }} questions explained · drag a marker, or select it and use ← → (Shift for whole seconds)
      </span>
    </div>
  </div>
</template>
