<script setup lang="ts">
import type { TaskRecording } from '#shared/utils/tasks'
import { uploadFile } from '~/services/http'

/**
 * One spoken answer to a task's prompt: optional thinking time, then a big microphone; the take is
 * kept to the time allowed, uploaded at once, and can be recorded again until the task is handed in.
 */
const props = defineProps<{ prompt: string, n: number, maxSeconds: number, prepSeconds: number, disabled?: boolean }>()
const model = defineModel<TaskRecording | null>({ default: null })
const { t } = useI18n()
const toast = useToast()
const rec = useRecorder()

const phase = ref<'idle' | 'prep' | 'recording' | 'uploading'>('idle')
const prepLeft = ref(0)
let prepTimer: ReturnType<typeof setInterval> | null = null

function begin() {
  if (props.disabled) return
  if (props.prepSeconds > 0) {
    phase.value = 'prep'
    prepLeft.value = props.prepSeconds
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
    model.value = { prompt: props.prompt, audioUrl: up.url, durationSeconds: Math.max(1, rec.elapsed.value) }
  } catch (e) {
    toast.add({ title: t('courses.notUploaded'), description: errorMessage(e), color: 'error' })
  } finally {
    phase.value = 'idle'
  }
}
watch(() => rec.elapsed.value, (s) => {
  if (phase.value === 'recording' && s >= props.maxSeconds) finish()
})
function redo() {
  model.value = null
  rec.reset()
}
onBeforeUnmount(() => {
  if (prepTimer) clearInterval(prepTimer)
})

const bars = computed(() => {
  const l = rec.levels.value.slice(-32)
  return [...Array.from({ length: 32 - l.length }, () => 0.04), ...l]
})
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
</script>

<template>
  <div
    class="rounded-2xl border-2 border-default p-4 flex flex-col gap-3"
    :data-testid="`task-recorder-${n}`"
  >
    <p
      v-if="prompt"
      class="font-bold text-highlighted flex items-start gap-2"
    >
      <span class="size-6 shrink-0 rounded-full bg-primary/10 text-primary text-xs font-extrabold grid place-items-center">{{ n }}</span>
      <span class="whitespace-pre-line">{{ prompt }}</span>
    </p>
    <div class="rounded-xl border-2 border-dashed border-accented p-4 flex flex-col items-center gap-2.5 text-center">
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
          class="flex items-center justify-center gap-[3px] h-12 w-full max-w-sm"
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
          class="grid place-items-center size-16 rounded-full bg-wrong text-white shadow-[0_5px_0_0_#9f1239] active:translate-y-1 active:shadow-none cursor-pointer"
          :aria-label="t('quiz.stopRecording')"
          @click="finish"
        >
          <UIcon
            name="i-lucide-square"
            class="size-6"
          />
        </button>
      </template>

      <template v-else-if="phase === 'uploading'">
        <UIcon
          name="i-lucide-loader-circle"
          class="size-8 text-primary animate-spin"
        />
        <p class="text-sm font-bold text-muted">
          {{ t('quiz.savingRecording') }}
        </p>
      </template>

      <template v-else-if="model?.audioUrl">
        <p class="text-sm font-extrabold text-correct flex items-center gap-1.5">
          <UIcon
            name="i-lucide-circle-check"
            class="size-5"
          />{{ t('quiz.recordingSaved', { s: model.durationSeconds ?? 0 }) }}
        </p>
        <AudioPlayer
          :src="mediaUrl(model.audioUrl)"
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
          class="grid place-items-center size-18 rounded-full bg-primary text-white shadow-[0_6px_0_0_var(--ui-color-primary-700)] active:translate-y-1 active:shadow-none cursor-pointer disabled:opacity-40"
          :aria-label="t('quiz.startRecording')"
          :data-testid="`task-record-${n}`"
          @click="begin"
        >
          <UIcon
            name="i-lucide-mic"
            class="size-8"
          />
        </button>
        <p class="text-xs text-muted">
          {{ t('quiz.upTo', { s: maxSeconds }) }}<template v-if="prepSeconds">
            · {{ t('quiz.thinkFirst', { s: prepSeconds }) }}
          </template>
        </p>
      </template>
    </div>
  </div>
</template>
