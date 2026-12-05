<script setup lang="ts">
import type { LmsQuestionDto, LmsQuestionGrade } from '#shared/utils/lms'

const props = defineProps<{
  question: LmsQuestionDto
  index: number
  modelValue: unknown
  grade?: LmsQuestionGrade | null
  disabled?: boolean
  hideFeedback?: boolean
  /** A live game scores by its own rules: no practice points chip. */
  hidePoints?: boolean
}>()

const emit = defineEmits<{ 'update:modelValue': [value: unknown] }>()
const { t } = useI18n()

const meta = computed(() => LMS_QUESTION_META[props.question.type] ?? LMS_QUESTION_META.SHORT_ANSWER)
const cfg = computed(() => props.question.config ?? {})
const useTwoColOptions = computed(() => {
  const opts = cfg.value.options ?? []
  return opts.length >= 2 && opts.length <= 6 && opts.every(o => (o.text?.length ?? 0) <= 36)
})
/** Choices with pictures are shown as picture cards in a grid. */
const pictureOptions = computed(() => (cfg.value.options ?? []).some(o => o.imageRef))
const optionsGrid = computed(() => (pictureOptions.value
  ? ((cfg.value.options ?? []).length > 4 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-4')
  : useTwoColOptions.value ? 'sm:grid-cols-2' : ''))

// ---- SENTENCE_BUILD ----
const sbAvailable = computed(() => {
  const pool = [...(cfg.value.words ?? [])]
  const picked = Array.isArray(props.modelValue) ? (props.modelValue as string[]) : []
  const remaining = [...pool]
  for (const w of picked) {
    const idx = remaining.indexOf(w)
    if (idx !== -1) remaining.splice(idx, 1)
  }
  return remaining
})
const sbPicked = computed(() => (Array.isArray(props.modelValue) ? (props.modelValue as string[]) : []))
function sbAdd(word: string) {
  if (props.disabled) return
  emit('update:modelValue', [...sbPicked.value, word])
}
function sbRemove(idx: number) {
  if (props.disabled) return
  const next = [...sbPicked.value]
  next.splice(idx, 1)
  emit('update:modelValue', next)
}
function sbClear() {
  if (props.disabled) return
  emit('update:modelValue', [])
}

// ---- ERROR_SPOT ----
const errorTokens = computed(() => tokenizeErrorSentence(props.question.context))
const errorVal = computed<{ index: number | null, correction: string }>(() => {
  const v = props.modelValue as { index?: number | null, correction?: string } | null
  return { index: typeof v?.index === 'number' ? v.index : null, correction: String(v?.correction ?? '') }
})
function pickErrorToken(idx: number) {
  if (props.disabled) return
  emit('update:modelValue', { index: idx, correction: errorVal.value.correction })
}
function setErrorCorrection(val: string) {
  if (props.disabled) return
  emit('update:modelValue', { index: errorVal.value.index, correction: val })
}

// ---- MCQ (multi-select) ----
const mcqSelected = computed(() => (Array.isArray(props.modelValue) ? (props.modelValue as string[]) : []))
function toggleMcq(key: string) {
  if (props.disabled) return
  const set = new Set(mcqSelected.value)
  if (set.has(key)) set.delete(key)
  else set.add(key)
  emit('update:modelValue', [...set])
}

// ---- SINGLE_CHOICE & TRUE_FALSE ----
const strVal = computed(() => String(props.modelValue ?? ''))
function setStr(v: string) {
  if (props.disabled) return
  emit('update:modelValue', v)
}

// ---- NOTE_COMPLETION / SUMMARY_COMPLETION / SUMMARY_DRAG_DROP ----
const gapSegments = computed(() => splitByGaps(props.question.context))
const gapMap = computed<Record<string, string>>(() => (props.modelValue && typeof props.modelValue === 'object' && !Array.isArray(props.modelValue) ? (props.modelValue as Record<string, string>) : {}))
function setGap(num: string, val: string) {
  if (props.disabled) return
  emit('update:modelValue', { ...gapMap.value, [num]: val })
}

// Drag & Drop + click-to-place for SUMMARY_DRAG_DROP
const activeGap = ref<string | null>(null)
const draggingKey = ref<string | null>(null)
const usedBankKeys = computed(() => new Set(Object.values(gapMap.value).filter(Boolean)))
const bankText = (key: string) => (cfg.value.wordBank ?? []).find(w => w.key === key)?.text ?? key

function assignBankWord(key: string) {
  if (props.disabled) return
  const gaps = parseGapNumbers(props.question.context)
  const target = activeGap.value || gaps.find(n => !gapMap.value[n]) || gaps[0]
  if (!target) return
  setGap(target, key)
  const nextEmpty = gaps.find(n => n !== target && !gapMap.value[n])
  activeGap.value = nextEmpty ?? null
}
function onDragStart(key: string, e: DragEvent) {
  draggingKey.value = key
  e.dataTransfer?.setData('text/plain', key)
}
function onDropGap(num: string, e: DragEvent) {
  if (props.disabled) return
  const key = e.dataTransfer?.getData('text/plain') || draggingKey.value
  if (key) setGap(num, key)
  draggingKey.value = null
}

// ---- ORDER ----
const orderItems = computed(() => {
  const source = cfg.value.items ?? []
  const ids = Array.isArray(props.modelValue) && (props.modelValue as string[]).length === source.length
    ? (props.modelValue as string[])
    : source.map(i => i.id)
  return ids.map(id => source.find(i => i.id === id)).filter((x): x is { id: string, text: string } => !!x)
})
const dragOrderIdx = ref<number | null>(null)
function moveOrder(from: number, to: number) {
  if (props.disabled) return
  const list = orderItems.value.map(i => i.id)
  if (to < 0 || to >= list.length || from === to) return
  const [moved] = list.splice(from, 1)
  list.splice(to, 0, moved!)
  emit('update:modelValue', list)
}
function onDropOrder(targetIdx: number) {
  if (dragOrderIdx.value === null) return
  moveOrder(dragOrderIdx.value, targetIdx)
  dragOrderIdx.value = null
}

// ---- TRANSLATION ----
const showHint = ref(false)

// ---- DICTATION ----
const audioEl = ref<HTMLAudioElement | null>(null)
const playbackRate = ref(1)
const playCount = ref(0)
const speakingTts = ref(false)
const canPlayMore = computed(() => !cfg.value.maxPlays || playCount.value < cfg.value.maxPlays)

function playDictation() {
  if (!canPlayMore.value) return
  if (props.question.audioRef && audioEl.value) {
    audioEl.value.playbackRate = playbackRate.value
    audioEl.value.currentTime = 0
    audioEl.value.play().catch(() => {})
    playCount.value++
    return
  }
  if (import.meta.client && 'speechSynthesis' in window && cfg.value.ttsText) {
    window.speechSynthesis.cancel()
    const utter = new SpeechSynthesisUtterance(cfg.value.ttsText)
    utter.lang = cfg.value.ttsLang || 'en-GB'
    utter.rate = playbackRate.value
    utter.onstart = () => { speakingTts.value = true }
    utter.onend = () => { speakingTts.value = false }
    utter.onerror = () => { speakingTts.value = false }
    window.speechSynthesis.speak(utter)
    playCount.value++
  }
}

// ---- DICTATION in timed segments (a recording or a YouTube video) ----
const segs = computed(() => cfg.value.segments ?? [])
const segMedia = ref<{ play: (a: number, b: number, r?: number) => Promise<void>, stop: () => void } | null>(null)
const segPlays = ref<Record<string, number>>({})
const segPlaying = ref<string | null>(null)
const segVal = computed<Record<string, string>>(() => (props.modelValue && typeof props.modelValue === 'object' && !Array.isArray(props.modelValue) ? props.modelValue as Record<string, string> : {}))
const segLeft = (id: string) => (cfg.value.maxPlays ? Math.max(0, cfg.value.maxPlays - (segPlays.value[id] ?? 0)) : null)
function playSeg(seg: { id: string, start: number, end: number }, review = false) {
  if (!review && segLeft(seg.id) === 0) return
  if (!review) segPlays.value = { ...segPlays.value, [seg.id]: (segPlays.value[seg.id] ?? 0) + 1 }
  segPlaying.value = seg.id
  segMedia.value?.play(seg.start, seg.end, playbackRate.value)
}
function setSeg(id: string, v: string) {
  if (props.disabled) return
  emit('update:modelValue', { ...segVal.value, [id]: v })
}
const fmtSeg = (sec: number) => clockTime(sec)

// ---- WRITTEN_RESPONSE ----
const wrWords = computed(() => (strVal.value.trim().match(/\S+/g) ?? []).length)
const wrTab = ref<'source' | 'answer'>('source')
const wrReview = computed(() => props.grade?.review ?? null)
const CRITERIA_LABEL: Record<string, string> = { content: 'quiz.critContent', ownWords: 'quiz.critOwnWords', language: 'quiz.critLanguage', organisation: 'quiz.critOrganisation' }

const tfChoices = computed(() => [
  { label: 'True', value: 'TRUE', icon: 'i-lucide-check-circle-2' },
  { label: 'False', value: 'FALSE', icon: 'i-lucide-x-circle' },
  ...(cfg.value.allowNotGiven ? [{ label: t('quiz.notGiven'), value: 'NOT_GIVEN', icon: 'i-lucide-help-circle' }] : [])
])

function singleTileState(val: string, key: string): 'selected' | 'correct' | 'wrong' | undefined {
  if (props.grade) {
    if (Array.isArray(props.grade.expected) && props.grade.expected.includes(key.toUpperCase())) return 'correct'
    if (val === key) return props.grade.isCorrect ? 'correct' : 'wrong'
    return undefined
  }
  return val === key ? 'selected' : undefined
}

function mcqTileState(key: string): 'selected' | 'correct' | 'wrong' | undefined {
  if (props.grade) {
    if (Array.isArray(props.grade.expected) && props.grade.expected.includes(key.toUpperCase())) return 'correct'
    if (mcqSelected.value.includes(key)) return 'wrong'
    return undefined
  }
  return mcqSelected.value.includes(key) ? 'selected' : undefined
}
</script>

<template>
  <section
    class="rounded-2xl border-2 bg-default p-5 sm:p-6 flex flex-col gap-5 transition-colors duration-200"
    :class="grade
      ? (grade.isCorrect
        ? 'border-correct/50 bg-correct/[0.03]'
        : 'border-wrong/50 bg-wrong/[0.03] animate-[game-shake_0.35s]')
      : 'border-accented'"
  >
    <!-- Question Header -->
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex items-start gap-3 min-w-0 flex-1">
        <span
          class="size-9 shrink-0 rounded-xl grid place-items-center text-sm font-extrabold border-b-3 transition-colors"
          :class="grade
            ? (grade.isCorrect
              ? 'bg-correct text-white border-emerald-700'
              : 'bg-wrong text-white border-rose-700')
            : 'bg-primary/12 text-primary border-primary/25'"
        >
          <UIcon
            v-if="grade"
            :name="grade.isCorrect ? 'i-lucide-check' : 'i-lucide-x'"
            class="size-5"
          />
          <template v-else>{{ index + 1 }}</template>
        </span>

        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2 mb-1.5">
            <span class="inline-flex items-center gap-1 rounded-lg bg-elevated px-2 py-0.5 text-xs font-bold text-toned">
              <UIcon
                :name="meta.icon"
                class="size-3.5 text-primary"
              />
              {{ t(`lmsq.${question.type}.short`) }}
            </span>
            <span
              v-if="!hidePoints"
              class="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-extrabold tabular-nums"
              :class="grade?.isCorrect ? 'bg-xp/15 text-amber-700 dark:text-xp' : 'bg-elevated text-muted'"
            >
              <UIcon
                name="i-lucide-zap"
                class="size-3.5"
                :class="grade?.isCorrect ? 'text-xp' : 'text-muted'"
              />
              <template v-if="grade">{{ grade.earned }}/{{ grade.max }}</template>
              <template v-else>+{{ question.points }}</template>
              pt{{ (grade ? grade.max : question.points) === 1 ? '' : 's' }}
            </span>
          </div>
          <p
            v-if="question.prompt"
            class="text-base sm:text-xl font-extrabold text-highlighted leading-snug text-pretty"
          >
            {{ question.prompt }}
          </p>
        </div>
      </div>
    </div>

    <!-- Optional Question Image -->
    <img
      v-if="question.imageRef && question.type !== 'WRITTEN_RESPONSE'"
      :src="mediaUrl(question.imageRef)"
      alt="Question illustration"
      class="max-h-64 rounded-2xl object-contain border-2 border-default self-start"
    >

    <!-- Optional question sound (dictation plays its own) -->
    <div
      v-if="question.audioRef && question.type !== 'DICTATION'"
      class="flex items-center gap-3 rounded-2xl border-2 border-default bg-muted/40 p-3"
      data-testid="question-sound"
    >
      <LmsSoundButton
        :src="question.audioRef"
        size="lg"
      />
      <span class="text-sm font-bold text-muted">{{ t('quiz.listenFirst') }}</span>
    </div>

    <!-- 1. SENTENCE_BUILD (Duolingo Word Bank) -->
    <div
      v-if="question.type === 'SENTENCE_BUILD'"
      class="flex flex-col gap-4"
    >
      <div class="min-h-18 rounded-2xl border-2 border-dashed border-accented bg-muted/60 p-3.5 flex flex-wrap items-center gap-2">
        <button
          v-for="(w, wi) in sbPicked"
          :key="`${w}-${wi}`"
          type="button"
          :disabled="disabled"
          class="tile px-3.5 py-2 text-sm sm:text-base font-extrabold cursor-pointer disabled:cursor-default"
          :data-state="grade ? (grade.isCorrect ? 'correct' : 'wrong') : 'selected'"
          @click="sbRemove(wi)"
        >
          {{ w }}
        </button>
        <span
          v-if="!sbPicked.length"
          class="text-sm font-semibold text-dimmed px-1"
        >{{ t('quiz.buildSentenceHint') }}</span>
        <UButton
          v-if="sbPicked.length && !disabled"
          icon="i-lucide-rotate-ccw"
          size="xs"
          color="neutral"
          variant="soft"
          class="ms-auto"
          :aria-label="t('quiz.clear')"
          @click="sbClear"
        />
      </div>
      <div class="flex flex-wrap gap-2.5">
        <button
          v-for="(w, wi) in sbAvailable"
          :key="`pool-${w}-${wi}`"
          type="button"
          :disabled="disabled"
          class="tile px-4 py-2 text-sm sm:text-base font-bold text-highlighted cursor-pointer disabled:opacity-45 disabled:cursor-default"
          @click="sbAdd(w)"
        >
          {{ w }}
        </button>
      </div>
    </div>

    <!-- 2. ERROR_SPOT -->
    <div
      v-else-if="question.type === 'ERROR_SPOT'"
      class="flex flex-col gap-3.5"
    >
      <div class="rounded-2xl border-2 border-default bg-muted/40 p-4 sm:p-5 flex flex-wrap gap-2 leading-8">
        <button
          v-for="(tok, ti) in errorTokens"
          :key="`${ti}-${tok}`"
          type="button"
          :disabled="disabled"
          class="tile px-3 py-1 text-sm sm:text-base font-bold cursor-pointer disabled:cursor-default"
          :data-state="grade?.errorSpot
            ? (ti === grade.errorSpot.expectedIndex
              ? 'correct'
              : ti === errorVal.index
                ? 'wrong'
                : undefined)
            : (errorVal.index === ti ? 'wrong' : undefined)"
          @click="pickErrorToken(ti)"
        >
          {{ tok }}
        </button>
      </div>
      <UFormField
        v-if="cfg.requireCorrection"
        :label="t('quiz.correction')"
      >
        <UInput
          :model-value="errorVal.correction"
          :disabled="disabled"
          :placeholder="t('quiz.correctionPlaceholder')"
          size="lg"
          class="w-full sm:max-w-md"
          @update:model-value="setErrorCorrection(String($event))"
        />
      </UFormField>
    </div>

    <!-- 3. MCQ (Multiple Answer) -->
    <div
      v-else-if="question.type === 'MCQ'"
      class="grid gap-2.5"
      :class="optionsGrid"
    >
      <button
        v-for="opt in cfg.options ?? []"
        :key="opt.key"
        type="button"
        :disabled="disabled"
        class="tile flex gap-3.5 text-start cursor-pointer disabled:cursor-default"
        :class="pictureOptions ? 'relative flex-col items-stretch p-2.5' : 'items-center px-4 py-3.5'"
        :data-state="mcqTileState(opt.key)"
        @click="toggleMcq(opt.key)"
      >
        <span
          class="size-8 rounded-lg grid place-items-center text-xs font-extrabold shrink-0 border-2 transition-colors"
          :class="[pictureOptions ? 'absolute top-1.5 start-1.5 z-10' : '', mcqTileState(opt.key) === 'correct'
            ? 'bg-correct text-white border-correct'
            : mcqTileState(opt.key) === 'wrong'
              ? 'bg-wrong text-white border-wrong'
              : mcqSelected.includes(opt.key)
                ? 'bg-primary text-white border-primary'
                : 'border-accented bg-muted text-muted']"
        >
          <UIcon
            v-if="mcqSelected.includes(opt.key) || mcqTileState(opt.key) === 'correct'"
            name="i-lucide-check"
            class="size-4"
          />
          <template v-else>{{ opt.key }}</template>
        </span>
        <LmsMediaContent
          :media="opt"
          :stacked="pictureOptions"
        />
      </button>
    </div>

    <!-- 4. SINGLE_CHOICE -->
    <div
      v-else-if="question.type === 'SINGLE_CHOICE'"
      class="grid gap-2.5"
      :class="optionsGrid"
    >
      <button
        v-for="opt in cfg.options ?? []"
        :key="opt.key"
        type="button"
        :disabled="disabled"
        class="tile flex gap-3.5 text-start cursor-pointer disabled:cursor-default"
        :class="pictureOptions ? 'relative flex-col items-stretch p-2.5' : 'items-center px-4 py-3.5'"
        :data-state="singleTileState(strVal, opt.key)"
        @click="setStr(opt.key)"
      >
        <span
          class="size-8 rounded-xl grid place-items-center text-xs font-extrabold shrink-0 border-2 transition-colors"
          :class="[pictureOptions ? 'absolute top-1.5 start-1.5 z-10' : '', singleTileState(strVal, opt.key) === 'correct'
            ? 'bg-correct text-white border-correct'
            : singleTileState(strVal, opt.key) === 'wrong'
              ? 'bg-wrong text-white border-wrong'
              : strVal === opt.key
                ? 'bg-primary text-white border-primary'
                : 'border-accented bg-muted text-muted']"
        >
          <UIcon
            v-if="singleTileState(strVal, opt.key) === 'correct'"
            name="i-lucide-check"
            class="size-4"
          />
          <UIcon
            v-else-if="singleTileState(strVal, opt.key) === 'wrong'"
            name="i-lucide-x"
            class="size-4"
          />
          <template v-else>{{ opt.key }}</template>
        </span>
        <LmsMediaContent
          :media="opt"
          :stacked="pictureOptions"
        />
      </button>
    </div>

    <!-- 5. SHORT_ANSWER -->
    <div
      v-else-if="question.type === 'SHORT_ANSWER'"
      class="flex flex-col gap-2"
    >
      <UInput
        :model-value="strVal"
        :disabled="disabled"
        :placeholder="cfg.placeholder || t('quiz.answerPlaceholder')"
        size="xl"
        class="w-full sm:max-w-lg"
        @update:model-value="setStr(String($event))"
      />
      <p
        v-if="cfg.wordLimit"
        class="text-xs font-bold text-muted"
      >
        {{ t('quiz.maxWordsHint', { n: cfg.wordLimit }) }}
      </p>
    </div>

    <!-- 6 & 7. NOTE_COMPLETION & SUMMARY_COMPLETION -->
    <div
      v-else-if="question.type === 'NOTE_COMPLETION' || question.type === 'SUMMARY_COMPLETION'"
      class="rounded-2xl border-2 border-default bg-muted/40 p-4 sm:p-5 text-sm sm:text-base leading-10"
      :class="question.type === 'NOTE_COMPLETION' ? 'whitespace-pre-line font-normal' : ''"
    >
      <template
        v-for="(seg, si) in gapSegments"
        :key="si"
      >
        <span v-if="seg.kind === 'text'">{{ seg.value }}</span>
        <span
          v-else
          class="inline-flex items-center gap-1.5 mx-1 align-middle"
        >
          <span class="size-5 rounded-md bg-primary/15 text-primary text-[11px] font-extrabold grid place-items-center">{{ seg.number }}</span>
          <input
            type="text"
            :value="gapMap[seg.number] ?? ''"
            :disabled="disabled"
            class="w-32 sm:w-44 px-3 py-1 text-sm font-bold rounded-xl border-2 border-b-4 bg-default text-highlighted focus:outline-none focus:border-primary transition-colors"
            :class="grade?.blanks?.[seg.number]
              ? (grade.blanks[seg.number]!.correct ? 'border-correct bg-correct/10 text-correct' : 'border-wrong bg-wrong/10 text-wrong')
              : 'border-accented'"
            :placeholder="t('quiz.gap', { n: seg.number })"
            @input="setGap(seg.number, ($event.target as HTMLInputElement).value)"
          >
          <span
            v-if="grade?.blanks?.[seg.number] && !grade.blanks[seg.number]!.correct && grade.blanks[seg.number]!.expected.length"
            class="rounded-lg bg-correct/15 px-2 py-0.5 text-xs font-extrabold text-correct"
          >
            {{ grade.blanks[seg.number]!.expected.join(' / ') }}
          </span>
        </span>
      </template>
      <p
        v-if="cfg.wordLimit"
        class="text-xs font-bold text-muted mt-3"
      >
        {{ t('quiz.maxWordsPerGap', { n: cfg.wordLimit }) }}
      </p>
    </div>

    <!-- 8. SUMMARY_DRAG_DROP -->
    <div
      v-else-if="question.type === 'SUMMARY_DRAG_DROP'"
      class="flex flex-col gap-4"
    >
      <div class="rounded-2xl border-2 border-default bg-muted/40 p-4 sm:p-5 text-sm sm:text-base leading-10">
        <template
          v-for="(seg, si) in gapSegments"
          :key="si"
        >
          <span v-if="seg.kind === 'text'">{{ seg.value }}</span>
          <span
            v-else
            class="inline-flex items-center gap-1.5 mx-1 align-middle"
          >
            <button
              type="button"
              :disabled="disabled"
              class="min-w-26 px-3 py-1 rounded-xl border-2 text-sm font-extrabold transition-all cursor-pointer"
              :class="grade?.blanks?.[seg.number]
                ? (grade.blanks[seg.number]!.correct
                  ? 'border-correct bg-correct/12 text-correct'
                  : 'border-wrong bg-wrong/12 text-wrong')
                : activeGap === seg.number
                  ? 'border-primary bg-primary/12 text-primary border-b-4'
                  : gapMap[seg.number]
                    ? 'border-primary/60 bg-primary/10 text-primary border-b-4'
                    : 'border-dashed border-accented bg-default text-dimmed hover:border-primary/50'"
              @click="gapMap[seg.number] ? setGap(seg.number, '') : (activeGap = seg.number)"
              @dragover.prevent
              @drop.prevent="onDropGap(seg.number, $event)"
            >
              {{ gapMap[seg.number] ? bankText(gapMap[seg.number]!) : t('quiz.gap', { n: seg.number }) }}
            </button>
            <span
              v-if="grade?.blanks?.[seg.number] && !grade.blanks[seg.number]!.correct && grade.blanks[seg.number]!.expected.length"
              class="rounded-lg bg-correct/15 px-2 py-0.5 text-xs font-extrabold text-correct"
            >
              {{ grade.blanks[seg.number]!.expected.map(bankText).join(' / ') }}
            </span>
          </span>
        </template>
      </div>

      <!-- Tactile Word Bank -->
      <div class="flex flex-wrap gap-2.5">
        <button
          v-for="w in cfg.wordBank ?? []"
          :key="w.key"
          type="button"
          :draggable="!disabled"
          :disabled="disabled || (!cfg.reuseWords && usedBankKeys.has(w.key))"
          class="tile px-3.5 py-2 text-sm font-bold text-highlighted flex items-center gap-2 cursor-grab active:cursor-grabbing disabled:opacity-35 disabled:cursor-not-allowed"
          @dragstart="onDragStart(w.key, $event)"
          @click="assignBankWord(w.key)"
        >
          <span class="size-5 rounded-md bg-primary/15 text-primary text-xs font-extrabold grid place-items-center">{{ w.key }}</span>
          <span>{{ w.text }}</span>
        </button>
      </div>
    </div>

    <!-- 9. TRUE_FALSE -->
    <div
      v-else-if="question.type === 'TRUE_FALSE'"
      class="flex flex-col gap-4"
    >
      <p
        v-if="question.context"
        class="rounded-2xl border-2 border-default bg-muted/40 p-4 text-sm sm:text-base font-semibold text-highlighted leading-relaxed"
      >
        {{ question.context }}
      </p>
      <div
        class="grid gap-2.5"
        :class="tfChoices.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'"
      >
        <button
          v-for="ch in tfChoices"
          :key="ch.value"
          type="button"
          :disabled="disabled"
          class="tile flex items-center justify-center gap-2.5 px-4 py-3.5 text-sm sm:text-base font-extrabold cursor-pointer disabled:cursor-default"
          :data-state="singleTileState(strVal, ch.value)"
          @click="setStr(ch.value)"
        >
          <UIcon
            :name="ch.icon"
            class="size-5 shrink-0"
          />
          <span>{{ ch.label }}</span>
        </button>
      </div>
    </div>

    <!-- 10. ORDER -->
    <div
      v-else-if="question.type === 'ORDER'"
      class="flex flex-col gap-2.5"
    >
      <div
        v-for="(item, oi) in orderItems"
        :key="item.id"
        :draggable="!disabled"
        class="tile flex items-center gap-3 px-4 py-3"
        :class="disabled ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'"
        :data-state="grade
          ? ((Array.isArray(grade.expected) && grade.expected[oi] === item.id) ? 'correct' : 'wrong')
          : undefined"
        @dragstart="dragOrderIdx = oi"
        @dragover.prevent
        @drop.prevent="onDropOrder(oi)"
      >
        <UIcon
          name="i-lucide-grip-vertical"
          class="size-4 text-dimmed shrink-0"
        />
        <span class="size-7 rounded-lg bg-primary/12 text-primary text-xs font-extrabold grid place-items-center shrink-0">{{ oi + 1 }}</span>
        <span class="text-sm sm:text-base font-bold text-highlighted flex-1">{{ item.text }}</span>
        <div
          v-if="!disabled"
          class="flex items-center gap-1 shrink-0"
        >
          <UButton
            icon="i-lucide-arrow-up"
            size="xs"
            color="neutral"
            variant="soft"
            :disabled="oi === 0"
            @click="moveOrder(oi, oi - 1)"
          />
          <UButton
            icon="i-lucide-arrow-down"
            size="xs"
            color="neutral"
            variant="soft"
            :disabled="oi === orderItems.length - 1"
            @click="moveOrder(oi, oi + 1)"
          />
        </div>
      </div>
    </div>

    <!-- 11. TRANSLATION -->
    <div
      v-else-if="question.type === 'TRANSLATION'"
      class="flex flex-col gap-3.5"
    >
      <div class="rounded-2xl border-2 border-default bg-muted/40 p-4 sm:p-5 flex flex-col gap-2.5">
        <div class="flex items-center gap-2 text-xs font-extrabold text-muted">
          <UBadge
            :label="cfg.sourceLang || t('quiz.source')"
            color="neutral"
            variant="subtle"
            size="sm"
          />
          <UIcon
            name="i-lucide-arrow-right"
            class="size-4 text-primary"
          />
          <UBadge
            :label="cfg.targetLang || t('quiz.target')"
            color="primary"
            variant="subtle"
            size="sm"
          />
          <UButton
            v-if="cfg.hint"
            :label="showHint ? t('quiz.hideHint') : t('quiz.showHint')"
            icon="i-lucide-lightbulb"
            size="xs"
            color="warning"
            variant="soft"
            class="ms-auto"
            @click="showHint = !showHint"
          />
        </div>
        <p class="text-base sm:text-lg font-extrabold text-highlighted leading-snug">
          {{ question.context }}
        </p>
        <p
          v-if="showHint && cfg.hint"
          class="text-xs sm:text-sm font-semibold text-amber-700 dark:text-xp bg-xp/10 rounded-xl px-3 py-2"
        >
          {{ cfg.hint }}
        </p>
      </div>
      <UTextarea
        :model-value="strVal"
        :disabled="disabled"
        :rows="2"
        size="lg"
        :placeholder="t('quiz.translationPlaceholder')"
        class="w-full"
        @update:model-value="setStr(String($event))"
      />
    </div>

    <!-- 12b. DICTATION in timed segments -->
    <div
      v-else-if="question.type === 'DICTATION' && segs.length"
      class="flex flex-col gap-3.5"
      data-testid="dict-segments"
    >
      <LmsSegmentMedia
        ref="segMedia"
        :src="question.audioRef"
        :youtube-url="cfg.youtubeUrl"
        :audio-only="cfg.audioOnly"
        @ended="segPlaying = null"
      />
      <div class="flex items-center gap-1.5">
        <span class="text-xs font-bold text-muted me-1">{{ t('quiz.speed') }}</span>
        <button
          v-for="r in [0.75, 1]"
          :key="r"
          type="button"
          class="tile px-3 py-1 text-xs font-extrabold cursor-pointer"
          :data-state="playbackRate === r ? 'selected' : undefined"
          @click="playbackRate = r"
        >
          {{ r === 0.75 ? '0.75×' : '1×' }}
        </button>
        <span
          v-if="cfg.maxPlays"
          class="ms-auto text-xs font-bold text-muted"
        >{{ t('quiz.playsEach', { n: cfg.maxPlays }) }}</span>
      </div>
      <div
        v-for="(seg, si) in segs"
        :key="seg.id"
        class="rounded-2xl border-2 p-3.5 flex flex-col gap-2.5 bg-muted/30"
        :class="grade?.segments?.[seg.id] ? (grade.segments[seg.id]!.exact ? 'border-correct/50' : 'border-warning/50') : 'border-default'"
      >
        <div class="flex items-center gap-3">
          <button
            type="button"
            class="grid place-items-center size-11 rounded-xl bg-primary text-white shadow-[0_3px_0_0_var(--ui-color-primary-700)] active:translate-y-0.5 active:shadow-[0_1px_0_0_var(--ui-color-primary-700)] cursor-pointer disabled:opacity-40"
            :disabled="!grade && segLeft(seg.id) === 0"
            :aria-label="t('quiz.play')"
            :data-testid="`seg-play-${si}`"
            @click="playSeg(seg, !!grade)"
          >
            <UIcon
              :name="segPlaying === seg.id ? 'i-lucide-volume-2' : (grade ? 'i-lucide-rotate-ccw' : 'i-lucide-play')"
              class="size-5"
            />
          </button>
          <div>
            <p class="text-sm font-extrabold text-highlighted">
              {{ t('quiz.segment', { n: si + 1 }) }}
            </p>
            <p class="text-xs text-muted tabular-nums">
              {{ fmtSeg(seg.start) }}–{{ fmtSeg(seg.end) }}
            </p>
          </div>
          <span
            v-if="!grade && segLeft(seg.id) != null"
            class="ms-auto text-xs font-bold tabular-nums"
            :class="segLeft(seg.id) ? 'text-muted' : 'text-error'"
          >{{ t('quiz.playsLeft', { n: segLeft(seg.id) }) }}</span>
          <span
            v-else-if="grade?.segments?.[seg.id]"
            class="ms-auto text-sm font-extrabold tabular-nums"
            :class="grade.segments[seg.id]!.exact ? 'text-correct' : 'text-warning'"
          >{{ Math.round(grade.segments[seg.id]!.accuracy * 100) }}%</span>
        </div>
        <UTextarea
          :model-value="segVal[seg.id] ?? ''"
          :disabled="disabled"
          :rows="1"
          autoresize
          :placeholder="t('quiz.dictationPlaceholder')"
          class="w-full"
          :data-testid="`seg-input-${si}`"
          @update:model-value="setSeg(seg.id, String($event))"
        />
        <div
          v-if="grade?.segments?.[seg.id]?.diff?.length"
          class="flex flex-wrap gap-1.5 text-sm"
        >
          <span
            v-for="(d, di) in grade.segments[seg.id]!.diff"
            :key="di"
            class="px-2 py-0.5 rounded-lg font-bold"
            :class="d.status === 'match'
              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
              : d.status === 'missing'
                ? 'bg-amber-100 text-amber-900 underline decoration-dotted dark:bg-amber-950/50 dark:text-amber-200'
                : 'bg-rose-100 text-rose-800 line-through dark:bg-rose-950/50 dark:text-rose-300'"
          >{{ d.word }}</span>
        </div>
      </div>
    </div>

    <!-- 13. WRITTEN_RESPONSE -->
    <div
      v-else-if="question.type === 'WRITTEN_RESPONSE'"
      class="flex flex-col gap-3.5"
      data-testid="written-response"
    >
      <UTabs
        v-if="question.context || question.imageRef"
        v-model="wrTab"
        :items="[{ label: cfg.mode === 'DESCRIBE_IMAGE' ? t('quiz.picture') : t('quiz.article'), value: 'source' }, { label: t('quiz.myAnswer'), value: 'answer' }]"
        :content="false"
        size="sm"
        class="lg:hidden"
      />
      <div class="grid lg:grid-cols-2 gap-3.5">
        <div
          v-if="question.context || question.imageRef"
          :class="wrTab === 'source' ? '' : 'max-lg:hidden'"
        >
          <img
            v-if="cfg.mode === 'DESCRIBE_IMAGE' && question.imageRef"
            :src="mediaUrl(question.imageRef)"
            :alt="t('quiz.picture')"
            class="w-full rounded-2xl border-2 border-default"
          >
          <div
            v-else-if="question.context"
            class="rounded-2xl border-2 border-default bg-muted/40 p-4 text-sm leading-relaxed text-toned whitespace-pre-line max-h-[28rem] overflow-y-auto"
          >
            {{ question.context }}
          </div>
        </div>
        <div
          class="flex flex-col gap-2"
          :class="[wrTab === 'answer' || !(question.context || question.imageRef) ? '' : 'max-lg:hidden', !(question.context || question.imageRef) ? 'lg:col-span-2' : '']"
        >
          <UTextarea
            :model-value="strVal"
            :disabled="disabled"
            :rows="10"
            autoresize
            :maxrows="24"
            :placeholder="t('quiz.writeHere')"
            class="w-full"
            data-testid="wr-answer"
            @update:model-value="setStr(String($event))"
          />
          <p
            class="text-xs font-bold tabular-nums"
            :class="(cfg.minWords && wrWords < cfg.minWords) || (cfg.maxWords && wrWords > cfg.maxWords) ? 'text-warning' : 'text-muted'"
          >
            {{ t('quiz.wordCount', { n: wrWords }) }}<template v-if="cfg.minWords || cfg.maxWords">
              · {{ cfg.minWords && cfg.maxWords ? t('quiz.wordRange', { min: cfg.minWords, max: cfg.maxWords }) : cfg.minWords ? t('quiz.wordMin', { n: cfg.minWords }) : t('quiz.wordMax', { n: cfg.maxWords }) }}
            </template>
          </p>
        </div>
      </div>

      <!-- Written response review -->
      <div
        v-if="wrReview"
        class="rounded-2xl border-2 border-default p-4 flex flex-col gap-3"
        data-testid="wr-review"
      >
        <div
          v-if="wrReview.status === 'PENDING'"
          class="flex items-center gap-2 text-sm text-warning font-extrabold"
        >
          <UIcon
            name="i-lucide-hourglass"
            class="size-4"
          />{{ t('quiz.waitingTeacher') }}
        </div>
        <template v-else>
          <div class="flex items-center gap-3">
            <span class="text-2xl font-extrabold tabular-nums text-highlighted">{{ wrReview.score ?? 0 }}<span class="text-sm text-muted">/100</span></span>
            <UBadge
              :label="wrReview.status === 'TEACHER' ? t('quiz.markedTeacher') : t('quiz.markedAi')"
              :icon="wrReview.status === 'TEACHER' ? 'i-lucide-user-check' : 'i-lucide-sparkles'"
              :color="wrReview.status === 'TEACHER' ? 'success' : 'primary'"
              variant="subtle"
            />
          </div>
          <p
            v-if="wrReview.teacherComment"
            class="text-sm rounded-xl bg-correct/10 text-toned p-3 font-medium"
          >
            <strong>{{ t('quiz.teacherSays') }}</strong> {{ wrReview.teacherComment }}
          </p>
          <div
            v-if="wrReview.criteria?.length"
            class="grid sm:grid-cols-2 gap-2.5"
          >
            <div
              v-for="c in wrReview.criteria"
              :key="c.key"
              class="rounded-xl border border-default bg-muted/40 p-3"
            >
              <div class="flex items-center justify-between text-xs font-extrabold">
                <span>{{ t(CRITERIA_LABEL[c.key] ?? c.key) }}</span>
                <span class="tabular-nums">{{ c.score }}/10</span>
              </div>
              <div class="h-2 rounded-full bg-accented/70 overflow-hidden mt-1.5">
                <div
                  class="h-full rounded-full"
                  :class="c.score >= 7 ? 'bg-correct' : c.score >= 5 ? 'bg-xp' : 'bg-wrong'"
                  :style="{ width: `${c.score * 10}%` }"
                />
              </div>
              <p class="text-xs text-muted mt-1.5">
                {{ c.comment }}
              </p>
            </div>
          </div>
          <ul
            v-if="wrReview.keyPoints?.length"
            class="flex flex-col gap-1.5 text-sm"
          >
            <li
              v-for="(k, ki) in wrReview.keyPoints"
              :key="ki"
              class="flex items-start gap-2"
            >
              <UIcon
                :name="k.covered === 'YES' ? 'i-lucide-circle-check' : k.covered === 'PARTLY' ? 'i-lucide-circle-dot' : 'i-lucide-circle-x'"
                class="size-4 mt-0.5 shrink-0"
                :class="k.covered === 'YES' ? 'text-correct' : k.covered === 'PARTLY' ? 'text-warning' : 'text-wrong'"
              />{{ k.point }}
            </li>
          </ul>
          <div
            v-if="wrReview.copied?.phrases?.length"
            class="rounded-xl bg-warning/10 p-3 text-xs flex flex-col gap-1"
          >
            <p class="font-extrabold text-warning">
              {{ t('quiz.copied', { n: wrReview.copied.percent }) }}
            </p>
            <p
              v-for="(ph, pi) in wrReview.copied.phrases"
              :key="pi"
              class="text-toned italic"
            >
              “{{ ph }}”
            </p>
          </div>
          <p
            v-if="wrReview.feedback"
            class="text-sm text-toned"
          >
            {{ wrReview.feedback }}
          </p>
        </template>
      </div>
    </div>

    <!-- 12. DICTATION (Iconic Duolingo Speaker + Slow Mode) -->
    <div
      v-else-if="question.type === 'DICTATION'"
      class="flex flex-col gap-3.5"
    >
      <audio
        v-if="question.audioRef"
        ref="audioEl"
        :src="mediaUrl(question.audioRef)"
        class="hidden"
      />
      <div class="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-default bg-muted/40 p-4">
        <button
          type="button"
          class="grid place-items-center size-14 rounded-2xl bg-primary text-white shadow-[0_4px_0_0_var(--ui-color-primary-700)] active:translate-y-0.5 active:shadow-[0_1px_0_0_var(--ui-color-primary-700)] cursor-pointer disabled:opacity-40 shrink-0"
          :disabled="!canPlayMore"
          :aria-label="speakingTts ? t('quiz.playing') : t('quiz.play')"
          @click="playDictation"
        >
          <UIcon
            name="i-lucide-volume-2"
            class="size-7"
            :class="speakingTts ? 'animate-pulse' : ''"
          />
        </button>
        <div class="flex items-center gap-2">
          <button
            v-for="r in [0.75, 1, 1.25]"
            :key="r"
            type="button"
            class="tile px-3 py-1.5 text-xs font-extrabold cursor-pointer flex items-center gap-1"
            :data-state="playbackRate === r ? 'selected' : undefined"
            @click="playbackRate = r"
          >
            <UIcon
              v-if="r === 0.75"
              name="i-lucide-turtle"
              class="size-3.5"
            />
            {{ r }}×
          </button>
        </div>
        <span class="ms-auto text-xs font-bold text-muted tabular-nums">
          {{ playCount }}{{ cfg.maxPlays ? ` / ${cfg.maxPlays}` : '' }}
        </span>
      </div>

      <UTextarea
        :model-value="strVal"
        :disabled="disabled"
        :rows="2"
        size="lg"
        :placeholder="t('quiz.dictationPlaceholder')"
        class="w-full"
        @update:model-value="setStr(String($event))"
      />

      <!-- Word-by-word Dictation diff on review -->
      <div
        v-if="grade?.diff?.length"
        class="rounded-2xl border-2 border-default bg-muted/40 p-3.5 flex flex-wrap gap-1.5 text-sm"
      >
        <span
          v-for="(d, di) in grade.diff"
          :key="di"
          class="px-2 py-0.5 rounded-lg font-bold"
          :class="d.status === 'match'
            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
            : d.status === 'missing'
              ? 'bg-amber-100 text-amber-900 underline decoration-dotted dark:bg-amber-950/50 dark:text-amber-200'
              : 'bg-rose-100 text-rose-800 line-through dark:bg-rose-950/50 dark:text-rose-300'"
        >
          {{ d.word }}
        </span>
      </div>
    </div>

    <!-- 14. MATCHING (tap to pair) -->
    <LmsMatchingPlayer
      v-else-if="question.type === 'MATCHING'"
      :left="cfg.matchLeft ?? []"
      :right="cfg.matchRight ?? []"
      :model-value="modelValue"
      :grade="grade"
      :disabled="disabled"
      @update:model-value="emit('update:modelValue', $event)"
    />

    <!-- 15. CATEGORIZE (sort into groups) -->
    <LmsCategorizePlayer
      v-else-if="question.type === 'CATEGORIZE'"
      :categories="cfg.categories ?? []"
      :items="cfg.sortItems ?? []"
      :model-value="modelValue"
      :grade="grade"
      :disabled="disabled"
      @update:model-value="emit('update:modelValue', $event)"
    />

    <!-- 16. SPEAKING (record an answer) -->
    <LmsSpeakingPlayer
      v-else-if="question.type === 'SPEAKING'"
      :config="cfg"
      :model-value="modelValue"
      :grade="grade"
      :disabled="disabled"
      @update:model-value="emit('update:modelValue', $event)"
    />

    <!-- Graded Feedback & Explanation -->
    <div
      v-if="grade && !hideFeedback && question.type !== 'WRITTEN_RESPONSE' && question.type !== 'SPEAKING'"
      class="rounded-2xl border-2 p-3.5 sm:p-4 text-sm flex items-start gap-3 animate-[duo-pop_0.2s_ease-out]"
      :class="grade.isCorrect
        ? 'bg-correct/10 border-correct/40 text-emerald-900 dark:text-emerald-200'
        : 'bg-wrong/10 border-wrong/40 text-rose-900 dark:text-rose-200'"
    >
      <span
        class="size-8 shrink-0 rounded-full grid place-items-center bg-default"
        :class="grade.isCorrect ? 'text-correct' : 'text-wrong'"
      >
        <UIcon
          :name="grade.isCorrect ? 'i-lucide-check' : 'i-lucide-x'"
          class="size-5"
        />
      </span>
      <div class="flex flex-col gap-1 min-w-0">
        <p class="font-extrabold">
          {{ grade.isCorrect ? t('quiz.correct') : t('quiz.review') }}
        </p>
        <p
          v-if="!grade.isCorrect && Array.isArray(grade.expected) && grade.expected.length && question.type !== 'ORDER'"
          class="text-xs sm:text-sm"
        >
          {{ t('game.correctAnswer') }}: <strong class="font-extrabold">{{ grade.expected.join(' / ') }}</strong>
        </p>
        <p
          v-if="!grade.isCorrect && grade.errorSpot && typeof grade.expected === 'object' && grade.expected"
          class="text-xs sm:text-sm"
        >
          {{ t('quiz.correction') }}: <strong class="font-extrabold">{{ ((grade.expected as any).corrections ?? []).join(' / ') }}</strong>
        </p>
        <p
          v-if="grade.explanation"
          class="text-xs sm:text-sm opacity-90 mt-0.5"
        >
          {{ grade.explanation }}
        </p>
      </div>
    </div>
  </section>
</template>
