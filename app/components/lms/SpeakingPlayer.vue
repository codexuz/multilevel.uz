<script setup lang="ts">
import type { LmsQuestionConfig, LmsQuestionGrade, SpokenAnswer } from '#shared/utils/lms'
import { uploadFile } from '~/services/http'

/**
 * A spoken answer. READ_ALOUD shows the text (with a "hear it" voice); RESPOND answers the prompt
 * (and its picture or sound). Optional thinking time, then a big microphone: the take is kept to
 * the time allowed, uploaded at once, and can be recorded again until the quiz is handed in.
 * After marking: the recording, the score, what was heard (word by word for read-aloud) and feedback.
 */
const props = defineProps<{ config: LmsQuestionConfig, modelValue: unknown, grade?: LmsQuestionGrade | null, disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: SpokenAnswer | null] }>()
const { t } = useI18n()
const toast = useToast()
const rec = useRecorder()

const answer = computed(() => (props.modelValue && typeof props.modelValue === 'object' ? props.modelValue as SpokenAnswer : null))
const readAloud = computed(() => props.config.speakingMode === 'READ_ALOUD')
const maxSeconds = computed(() => props.config.maxSeconds || (readAloud.value ? 30 : 60))
const phase = ref<'idle' | 'prep' | 'recording' | 'uploading'>('idle')
const prepLeft = ref(0)
let prepTimer: ReturnType<typeof setInterval> | null = null

function begin() {
  if (props.disabled) return
  const prep = props.config.prepSeconds ?? 0
  if (prep > 0) {
    phase.value = 'prep'
    prepLeft.value = prep
    prepTimer = setInterval(() => {
      prepLeft.value -= 1
      if (prepLeft.value <= 0) startRecording()
    }, 1000)
    return
  }
  startRecording()
}
async function startRecording() {
  if (prepTimer) clearInterval(prepTimer)
  prepTimer = null
  await rec.start()
  if (rec.error.value) {
    phase.value = 'idle'
    toast.add({ title: t('quiz.micBlocked'), description: rec.error.value, color: 'error' })
    return
  }
  phase.value = 'recording'
}
async function finish() {
  if (phase.value !== 'recording') return
  rec.stop()
  phase.value = 'uploading'
  // The take arrives a moment after stopping.
  const blob = await new Promise<Blob | null>((resolve) => {
    const stop = watch(rec.blob, (b) => {
      if (b) {
        stop()
        resolve(b)
      }
    }, { immediate: true })
    setTimeout(() => resolve(rec.blob.value), 3000)
  })
  if (!blob || blob.size < 500) {
    phase.value = 'idle'
    toast.add({ title: t('quiz.nothingRecorded'), color: 'warning' })
    return
  }
  try {
    const up = await uploadFile(blob, { purpose: 'recording' })
    emit('update:modelValue', { audioUrl: up.url, durationSeconds: Math.max(1, rec.elapsed.value) })
  } catch (e) {
    toast.add({ title: t('courses.notUploaded'), description: errorMessage(e), color: 'error' })
  } finally {
    phase.value = 'idle'
  }
}
watch(() => rec.elapsed.value, (s) => {
  if (phase.value === 'recording' && s >= maxSeconds.value) finish()
})
function redo() {
  emit('update:modelValue', null)
  rec.reset()
}
onBeforeUnmount(() => {
  if (prepTimer) clearInterval(prepTimer)
})

// "Hear it": the browser reads the text aloud, as a model.
const speakingModel = ref(false)
function hearModel() {
  if (!import.meta.client || !('speechSynthesis' in window) || !props.config.targetText) return
  window.speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(props.config.targetText)
  u.lang = 'en-GB'
  u.rate = 0.9
  u.onstart = () => { speakingModel.value = true }
  u.onend = () => { speakingModel.value = false }
  u.onerror = () => { speakingModel.value = false }
  window.speechSynthesis.speak(u)
}

const bars = computed(() => {
  const l = rec.levels.value.slice(-36)
  return [...Array.from({ length: 36 - l.length }, () => 0.04), ...l]
})
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
/** The text as written, each word marked heard or not (the diff's words are normalised). */
const readMarks = computed(() => {
  const words = String(props.config.targetText ?? '').trim().split(/\s+/).filter(Boolean)
  const marks = (props.grade?.spoken?.diff ?? []).filter(d => d.status !== 'extra')
  if (!marks.length) return null
  return marks.length === words.length ? words.map((w, i) => ({ word: w, ok: marks[i]!.status === 'match' })) : marks.map(m => ({ word: m.word, ok: m.status === 'match' }))
})
const review = computed(() => props.grade?.review ?? null)
const spoken = computed(() => props.grade?.spoken ?? null)
const scoreColor = computed(() => ((review.value?.score ?? 0) >= 70 ? 'text-correct' : (review.value?.score ?? 0) >= 40 ? 'text-amber-500' : 'text-wrong'))
</script>

<template>
  <div
    class="flex flex-col gap-4"
    data-testid="speaking"
  >
    <!-- What to say -->
    <div
      v-if="readAloud && config.targetText"
      class="rounded-2xl border-2 border-default bg-muted/40 p-4 flex items-start gap-3"
    >
      <button
        type="button"
        class="grid place-items-center size-11 shrink-0 rounded-xl bg-sky-500 text-white shadow-[0_3px_0_0_#0369a1] active:translate-y-0.5 active:shadow-none cursor-pointer"
        :aria-label="t('quiz.hearIt')"
        @click="hearModel"
      >
        <UIcon
          name="i-lucide-volume-2"
          class="size-5.5"
          :class="speakingModel ? 'animate-pulse' : ''"
        />
      </button>
      <p class="text-lg sm:text-xl font-extrabold text-highlighted leading-snug">
        <template v-if="grade && readMarks">
          <span
            v-for="(d, i) in readMarks"
            :key="i"
            :class="d.ok ? 'text-correct' : 'text-wrong underline decoration-wavy decoration-2'"
          >{{ d.word }}{{ i < readMarks.length - 1 ? ' ' : '' }}</span>
        </template>
        <template v-else>
          {{ config.targetText }}
        </template>
      </p>
    </div>

    <!-- Recorder (before marking) -->
    <div
      v-if="!grade"
      class="rounded-2xl border-2 border-dashed border-accented p-4 sm:p-5 flex flex-col items-center gap-3 text-center"
    >
      <template v-if="phase === 'prep'">
        <p class="text-sm font-bold text-muted">
          {{ t('quiz.getReady') }}
        </p>
        <p class="text-4xl font-extrabold tabular-nums text-primary">
          {{ prepLeft }}
        </p>
        <UButton
          :label="t('quiz.startNow')"
          variant="soft"
          size="sm"
          @click="startRecording"
        />
      </template>

      <template v-else-if="phase === 'recording'">
        <div
          class="flex items-center justify-center gap-[3px] h-14 w-full max-w-sm"
          aria-hidden="true"
        >
          <span
            v-for="(lv, i) in bars"
            :key="i"
            class="w-1.5 rounded-full bg-wrong transition-[height] duration-75"
            :style="{ height: `${Math.max(6, Math.round(lv * 100))}%` }"
          />
        </div>
        <p class="text-sm font-extrabold tabular-nums text-highlighted">
          {{ clock(rec.elapsed.value) }} / {{ clock(maxSeconds) }}
        </p>
        <button
          type="button"
          class="grid place-items-center size-18 rounded-full bg-wrong text-white shadow-[0_5px_0_0_#9f1239] active:translate-y-1 active:shadow-none cursor-pointer"
          :aria-label="t('quiz.stopRecording')"
          data-testid="speak-stop"
          @click="finish"
        >
          <UIcon
            name="i-lucide-square"
            class="size-7"
          />
        </button>
        <p class="text-xs text-muted">
          {{ t('quiz.tapToStop') }}
        </p>
      </template>

      <template v-else-if="phase === 'uploading'">
        <UIcon
          name="i-lucide-loader-circle"
          class="size-9 text-primary animate-spin"
        />
        <p class="text-sm font-bold text-muted">
          {{ t('quiz.savingRecording') }}
        </p>
      </template>

      <template v-else-if="answer?.audioUrl">
        <p class="text-sm font-extrabold text-correct flex items-center gap-1.5">
          <UIcon
            name="i-lucide-circle-check"
            class="size-5"
          />{{ t('quiz.recordingSaved', { s: answer.durationSeconds ?? 0 }) }}
        </p>
        <AudioPlayer
          :src="mediaUrl(answer.audioUrl)"
          compact
          class="w-full max-w-md"
        />
        <UButton
          v-if="!disabled"
          :label="t('quiz.recordAgain')"
          icon="i-lucide-rotate-ccw"
          color="neutral"
          variant="soft"
          size="sm"
          @click="redo"
        />
      </template>

      <template v-else>
        <button
          type="button"
          :disabled="disabled"
          class="grid place-items-center size-20 rounded-full bg-primary text-white shadow-[0_6px_0_0_var(--ui-color-primary-700)] active:translate-y-1 active:shadow-none cursor-pointer disabled:opacity-40"
          :aria-label="t('quiz.startRecording')"
          data-testid="speak-start"
          @click="begin"
        >
          <UIcon
            name="i-lucide-mic"
            class="size-9"
          />
        </button>
        <p class="text-sm font-bold text-highlighted">
          {{ readAloud ? t('quiz.tapToRead') : t('quiz.tapToAnswer') }}
        </p>
        <p class="text-xs text-muted">
          {{ t('quiz.upTo', { s: maxSeconds }) }}<template v-if="config.prepSeconds">
            · {{ t('quiz.thinkFirst', { s: config.prepSeconds }) }}
          </template>
        </p>
      </template>
    </div>

    <!-- After marking -->
    <div
      v-else
      class="flex flex-col gap-3"
      data-testid="speaking-result"
    >
      <AudioPlayer
        v-if="spoken?.audioUrl"
        :src="mediaUrl(spoken.audioUrl)"
        compact
      />
      <p
        v-else
        class="text-sm text-muted"
      >
        {{ t('quiz.nothingRecorded') }}
      </p>
      <div
        v-if="review?.status === 'PENDING'"
        class="rounded-2xl bg-warning/10 border-2 border-warning/30 p-3 text-sm font-bold text-amber-800 dark:text-amber-200 flex items-center gap-2"
      >
        <UIcon
          name="i-lucide-hourglass"
          class="size-5 shrink-0"
        />{{ t('quiz.speakingPending') }}
      </div>
      <div
        v-else-if="review"
        class="rounded-2xl border-2 border-default p-3.5 flex flex-col gap-2.5"
      >
        <div class="flex items-center gap-3">
          <span
            class="text-3xl font-extrabold tabular-nums"
            :class="scoreColor"
          >{{ review.score ?? 0 }}%</span>
          <span class="text-xs font-bold text-muted">
            {{ review.status === 'TEACHER' ? t('quiz.teacherMarked') : t('quiz.aiMarked') }}
          </span>
        </div>
        <div
          v-if="spoken?.bands"
          class="flex flex-wrap gap-1.5"
        >
          <span
            v-for="k in (['fluency', 'vocabulary', 'grammar', 'pronunciation'] as const)"
            :key="k"
            class="rounded-lg bg-elevated px-2 py-0.5 text-xs font-bold"
          >{{ t(`quiz.band_${k}`) }} {{ spoken.bands[k] }}/9</span>
        </div>
        <p
          v-if="review.feedback"
          class="text-sm text-toned"
        >
          {{ review.feedback }}
        </p>
        <p
          v-if="review.teacherComment"
          class="text-sm text-highlighted"
        >
          <strong>{{ t('quiz.teacherSays') }}</strong> {{ review.teacherComment }}
        </p>
        <ul
          v-if="spoken?.improvements?.length"
          class="text-xs text-toned list-disc ps-4"
        >
          <li
            v-for="(s, i) in spoken.improvements"
            :key="i"
          >
            {{ s }}
          </li>
        </ul>
        <details
          v-if="spoken?.transcript"
          class="text-xs"
        >
          <summary class="cursor-pointer font-bold text-muted">
            {{ t('quiz.whatWeHeard') }}
          </summary>
          <p class="mt-1 italic text-toned">
            “{{ spoken.transcript }}”
          </p>
        </details>
      </div>
    </div>
  </div>
</template>
