<script setup lang="ts">
import type { LmsExerciseDto, LmsQuestionDto, LmsQuestionGrade } from '#shared/utils/lms'

interface ExerciseAttemptDto {
  id: string
  questionIds?: string[] | null
  score: number
  earnedPoints: number
  totalPoints: number
  passed: boolean
  answers: Record<string, unknown>
  results: Record<string, LmsQuestionGrade>
  submittedAt: string
}

interface ExercisePayload extends LmsExerciseDto {
  teaches: boolean
  previewMode?: boolean
  canRevealAnswers?: boolean
  totalQuestionPool?: number
  questions: LmsQuestionDto[]
  allQuestions?: LmsQuestionDto[]
  attempts: ExerciseAttemptDto[]
}

const props = defineProps<{ exerciseId: string, preview?: boolean }>()
const emit = defineEmits<{ completed: [{ passed: boolean, autoCompletedLesson: boolean }] }>()
const { t } = useI18n()

const toast = useToast()
const query = computed(() => (props.preview ? { preview: '1' } : {}))
const { data: ex, status, refresh } = await useFetch<ExercisePayload>(() => `/api/course-exercises/${props.exerciseId}`, { query })

const answers = ref<Record<string, unknown>>({})
const checkedGrades = ref<Record<string, LmsQuestionGrade>>({})
const checkingId = ref<string | null>(null)
const currentIdx = ref(0)
const activeResult = ref<ExerciseAttemptDto | null>(null)
const showReviewList = ref(true)
const submitting = ref(false)
const startedAt = ref(Date.now())
const secondsLeft = ref<number | null>(null)
const combo = ref(0)
const bestCombo = ref(0)
let timer: ReturnType<typeof setInterval> | null = null

const isSingleLayout = computed(() => (ex.value?.questionLayout ?? 'FULL_PAGE') === 'SINGLE_QUESTION')
const showCheckBtn = computed(() => !!ex.value?.allowCheckButton || ex.value?.answerShowing === 'IMMEDIATE')

/** Questions displayed right now: active attempt's exact subset when reviewing, or current quiz questions when taking. */
const displayedQuestions = computed<LmsQuestionDto[]>(() => {
  if (!ex.value) return []
  if (activeResult.value?.questionIds?.length) {
    const pool = new Map((ex.value.allQuestions ?? ex.value.questions).map(q => [q.id, q]))
    const matched = activeResult.value.questionIds.map(id => pool.get(id)).filter((q): q is LmsQuestionDto => !!q)
    if (matched.length) return matched
  }
  return ex.value.questions
})

const currentQuestion = computed(() => displayedQuestions.value[currentIdx.value] ?? null)
const currentChecked = computed(() => (currentQuestion.value ? checkedGrades.value[currentQuestion.value.id] ?? null : null))

function isAnswered(val: unknown): boolean {
  if (val == null) return false
  if (typeof val === 'string') return val.trim().length > 0
  if (Array.isArray(val)) return val.length > 0
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>
    if ('index' in obj && typeof obj.index === 'number') return true
    return Object.values(obj).some(v => typeof v === 'string' && v.trim().length > 0)
  }
  return false
}

const answeredCount = computed(() => displayedQuestions.value.filter(q => isAnswered(answers.value[q.id])).length)
const progressPct = computed(() => {
  const total = displayedQuestions.value.length
  if (!total) return 0
  if (activeResult.value) return 100
  if (isSingleLayout.value) return Math.round(((currentIdx.value + (currentChecked.value ? 1 : 0)) / total) * 100)
  return Math.round((answeredCount.value / total) * 100)
})

const praise = computed(() => [t('game.praise1'), t('game.praise2'), t('game.praise3'), t('game.praise4')][currentIdx.value % 4])

function initRun() {
  answers.value = {}
  checkedGrades.value = {}
  currentIdx.value = 0
  activeResult.value = null
  showReviewList.value = true
  combo.value = 0
  bestCombo.value = 0
  startedAt.value = Date.now()
  if (timer) clearInterval(timer)
  if (ex.value?.timeLimitSeconds) {
    secondsLeft.value = ex.value.timeLimitSeconds
    timer = setInterval(() => {
      if (secondsLeft.value == null) return
      secondsLeft.value = Math.max(0, secondsLeft.value - 1)
      if (secondsLeft.value === 0) {
        if (timer) clearInterval(timer)
        submit()
      }
    }, 1000)
  } else {
    secondsLeft.value = null
  }
}

watch(() => props.exerciseId, () => initRun())
watch(ex, (v) => {
  if (!v) return
  if (currentIdx.value >= v.questions.length) currentIdx.value = 0
  if (v.timeLimitSeconds && secondsLeft.value === null && !activeResult.value) initRun()
}, { immediate: true })

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})

const canRetry = computed(() => {
  if (!ex.value) return false
  if (ex.value.teaches) return true
  if (!ex.value.maxAttempts) return true
  return ex.value.attempts.length < ex.value.maxAttempts
})

const fmtClock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`

async function checkQuestion(q: LmsQuestionDto) {
  if (!ex.value || checkingId.value || activeResult.value) return
  checkingId.value = q.id
  try {
    const res = await $fetch<{ grade: LmsQuestionGrade }>(`/api/course-exercises/${ex.value.id}/check-question`, {
      method: 'POST',
      body: { questionId: q.id, answer: answers.value[q.id] }
    })
    checkedGrades.value = { ...checkedGrades.value, [q.id]: res.grade }
    if (res.grade.isCorrect) {
      combo.value++
      bestCombo.value = Math.max(bestCombo.value, combo.value)
    } else {
      combo.value = 0
    }
  } catch (e) {
    toast.add({ title: t('quiz.notSent'), description: errorMessage(e), color: 'error' })
  } finally {
    checkingId.value = null
  }
}

const gradeFor = (qId: string): LmsQuestionGrade | null => {
  if (activeResult.value) return activeResult.value.results?.[qId] ?? null
  return checkedGrades.value[qId] ?? null
}

async function submit() {
  if (!ex.value || submitting.value || activeResult.value) return
  submitting.value = true
  if (timer) clearInterval(timer)
  try {
    const res = await $fetch<{ attempt: ExerciseAttemptDto, autoCompletedLesson: boolean }>(`/api/course-exercises/${ex.value.id}/submit`, {
      method: 'POST',
      body: {
        questionIds: ex.value.questions.map(q => q.id),
        answers: answers.value,
        durationSeconds: Math.round((Date.now() - startedAt.value) / 1000)
      }
    })
    activeResult.value = res.attempt
    showReviewList.value = false
    await refresh()
    toast.add({
      title: res.attempt.passed ? t('quiz.passedToast', { score: res.attempt.score }) : t('quiz.scoredToast', { score: res.attempt.score }),
      description: res.autoCompletedLesson ? t('quiz.quizCompletedDesc') : t('quiz.points', { got: res.attempt.earnedPoints, of: res.attempt.totalPoints }),
      color: res.attempt.passed ? 'success' : 'warning'
    })
    emit('completed', { passed: res.attempt.passed, autoCompletedLesson: res.autoCompletedLesson })
  } catch (e) {
    toast.add({ title: t('quiz.notSent'), description: errorMessage(e), color: 'error' })
  } finally {
    submitting.value = false
  }
}

function viewAttempt(att: ExerciseAttemptDto) {
  answers.value = JSON.parse(JSON.stringify(att.answers ?? {}))
  checkedGrades.value = {}
  currentIdx.value = 0
  activeResult.value = att
  showReviewList.value = true
}

function pillClass(q: LmsQuestionDto, idx: number) {
  const g = gradeFor(q.id)
  if (idx === currentIdx.value) return 'bg-primary text-white border-primary-700'
  if (g) return g.isCorrect ? 'bg-correct/15 text-correct border-correct/50' : 'bg-wrong/15 text-wrong border-wrong/50'
  if (isAnswered(answers.value[q.id])) return 'bg-primary/12 text-primary border-primary/40'
  return 'bg-default text-muted border-accented hover:bg-elevated'
}
</script>

<template>
  <div
    class="flex flex-col gap-5"
    data-testid="exercise-player"
  >
    <USkeleton
      v-if="status === 'pending' && !ex"
      class="h-56 w-full rounded-2xl"
    />

    <template v-else-if="ex">
      <!-- Duolingo Top Progress HUD -->
      <div
        v-if="displayedQuestions.length"
        class="rounded-2xl border-2 border-accented bg-default p-4 flex flex-col gap-3"
      >
        <div class="flex items-center gap-3 sm:gap-4">
          <div
            class="flex-1 h-4 rounded-full bg-accented/75 overflow-hidden"
            role="progressbar"
            :aria-valuenow="progressPct"
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <div
              class="relative h-full rounded-full bg-correct transition-[width] duration-500 ease-out"
              :style="{ width: `${Math.max(activeResult ? 100 : 5, progressPct)}%` }"
            >
              <span class="absolute inset-x-2 top-1 h-1 rounded-full bg-white/35" />
            </div>
          </div>

          <span
            class="inline-flex items-center gap-1 font-extrabold text-sm tabular-nums shrink-0"
            :class="combo >= 2 ? 'text-flame' : 'text-dimmed'"
            :title="t('game.inARow', { n: combo })"
          >
            <UIcon
              name="i-lucide-flame"
              class="size-5"
            />
            {{ combo }}
          </span>

          <span
            v-if="secondsLeft !== null && !activeResult"
            class="inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-extrabold tabular-nums shrink-0"
            :class="secondsLeft < 60 ? 'bg-wrong/15 text-wrong animate-pulse' : 'bg-info/15 text-info'"
          >
            <UIcon
              name="i-lucide-timer"
              class="size-4"
            />
            {{ fmtClock(secondsLeft) }}
          </span>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-muted">
          <div class="flex flex-wrap items-center gap-2">
            <span class="inline-flex items-center gap-1 text-highlighted">
              <UIcon
                name="i-lucide-sparkles"
                class="size-3.5 text-primary"
              />
              {{ isSingleLayout && !activeResult ? t('quizSettings.questionOf', { n: currentIdx + 1, total: displayedQuestions.length }) : `${answeredCount}/${displayedQuestions.length} ${t('quiz.answeredShort')}` }}
            </span>
            <span>·</span>
            <span>{{ t('quiz.passMark', { n: ex.passingScore }) }}</span>
            <template v-if="ex.maxAttempts">
              <span>·</span>
              <span>{{ t('quiz.attempts', { n: ex.attempts.length, of: ex.maxAttempts }) }}</span>
            </template>
          </div>

          <p
            v-if="ex.instructions && !activeResult"
            class="text-xs text-muted line-clamp-1"
          >
            {{ ex.instructions }}
          </p>
        </div>

        <!-- Step pills for Single Question mode -->
        <div
          v-if="isSingleLayout && !activeResult"
          class="flex flex-wrap gap-1.5 pt-0.5"
        >
          <button
            v-for="(q, idx) in displayedQuestions"
            :key="q.id"
            type="button"
            class="size-8 rounded-xl border-2 border-b-3 text-xs font-extrabold grid place-items-center transition-all cursor-pointer active:translate-y-0.5"
            :class="pillClass(q, idx)"
            @click="currentIdx = idx"
          >
            {{ idx + 1 }}
          </button>
        </div>
      </div>

      <!-- Max attempts reached notice -->
      <UAlert
        v-if="!activeResult && !canRetry && ex.attempts.length"
        color="warning"
        variant="subtle"
        icon="i-lucide-lock"
        :title="t('quiz.maxAttemptsReached', { n: ex.maxAttempts })"
      />

      <!-- DUOLINGO ROUND COMPLETE CELEBRATION SCREEN -->
      <section
        v-if="activeResult"
        class="rounded-3xl border-2 p-6 sm:p-8 flex flex-col items-center text-center gap-6 bg-default animate-[duo-pop_0.28s_ease-out]"
        :class="activeResult.passed ? 'border-correct/50' : 'border-warning/50'"
        data-testid="quiz-celebration"
      >
        <div
          class="grid place-items-center size-24 rounded-full"
          :class="activeResult.passed ? 'bg-xp/15 text-xp' : 'bg-warning/15 text-warning'"
        >
          <UIcon
            :name="activeResult.passed ? 'i-lucide-trophy' : 'i-lucide-target'"
            class="size-13"
          />
        </div>

        <div>
          <h2 class="text-2xl sm:text-3xl font-extrabold text-highlighted">
            {{ activeResult.passed ? t('quiz.celebrationPassed') : t('quiz.celebrationKeepTrying') }}
          </h2>
          <p class="text-sm text-muted mt-1">
            {{ ex.title }}
          </p>
        </div>

        <!-- 3 Iconic Duolingo Stat Cards -->
        <div class="grid grid-cols-3 gap-3 w-full max-w-lg">
          <div class="rounded-2xl border-2 border-correct overflow-hidden bg-default">
            <p class="bg-correct text-white text-[11px] font-extrabold uppercase tracking-wide py-1.5 px-2">
              {{ t('game.accuracy') }}
            </p>
            <p class="py-3 text-xl sm:text-2xl font-extrabold text-correct tabular-nums">
              {{ activeResult.score }}%
            </p>
          </div>
          <div class="rounded-2xl border-2 border-xp overflow-hidden bg-default">
            <p class="bg-xp text-white text-[11px] font-extrabold uppercase tracking-wide py-1.5 px-2">
              {{ t('quiz.pointsShort') }}
            </p>
            <p class="py-3 text-xl sm:text-2xl font-extrabold text-xp tabular-nums flex items-center justify-center gap-1">
              <UIcon
                name="i-lucide-zap"
                class="size-5"
              />
              {{ activeResult.earnedPoints }}/{{ activeResult.totalPoints }}
            </p>
          </div>
          <div class="rounded-2xl border-2 border-primary overflow-hidden bg-default">
            <p class="bg-primary text-white text-[11px] font-extrabold uppercase tracking-wide py-1.5 px-2">
              {{ bestCombo >= 2 ? t('game.bestStreak') : t('quiz.targetLabel') }}
            </p>
            <p class="py-3 text-xl sm:text-2xl font-extrabold text-primary tabular-nums flex items-center justify-center gap-1">
              <UIcon
                :name="bestCombo >= 2 ? 'i-lucide-flame' : 'i-lucide-flag'"
                class="size-5"
              />
              {{ bestCombo >= 2 ? bestCombo : `${ex.passingScore}%` }}
            </p>
          </div>
        </div>

        <UAlert
          v-if="ex.canRevealAnswers === false"
          color="neutral"
          variant="subtle"
          icon="i-lucide-eye-off"
          :title="t('quizSettings.answersHiddenNotice')"
          class="w-full max-w-lg text-start"
        />

        <div class="flex flex-wrap items-center justify-center gap-3 w-full max-w-lg">
          <UButton
            v-if="canRetry"
            :label="t('tp.tryAgain')"
            icon="i-lucide-rotate-cw"
            color="primary"
            size="lg"
            class="duo-press font-extrabold min-w-40 justify-center"
            @click="initRun"
          />
          <UButton
            :label="showReviewList ? t('quiz.hideAnswers') : t('quiz.reviewAnswers')"
            :icon="showReviewList ? 'i-lucide-chevron-up' : 'i-lucide-list-checks'"
            color="neutral"
            variant="outline"
            size="lg"
            class="font-extrabold"
            @click="showReviewList = !showReviewList"
          />
        </div>
      </section>

      <!-- SINGLE QUESTION LAYOUT (Duolingo Step-by-Step + Bottom Verdict Dock) -->
      <template v-if="displayedQuestions.length && isSingleLayout && !activeResult">
        <div
          v-if="currentQuestion"
          :key="currentQuestion.id"
          class="flex flex-col gap-4 animate-[game-in_0.2s_ease-out]"
        >
          <LmsQuestionPlayer
            v-model="answers[currentQuestion.id]"
            :question="currentQuestion"
            :index="currentIdx"
            :grade="gradeFor(currentQuestion.id)"
            :disabled="!!activeResult || !!checkedGrades[currentQuestion.id]"
            :hide-feedback="!!currentChecked"
          />

          <!-- Duolingo Bottom Verdict & Action Dock -->
          <div
            class="rounded-2xl border-2 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors duration-200"
            :class="currentChecked
              ? (currentChecked.isCorrect
                ? 'bg-correct/10 border-correct/40'
                : 'bg-wrong/10 border-wrong/40')
              : 'bg-default border-accented'"
          >
            <!-- Verdict Display after Check -->
            <div
              v-if="currentChecked"
              class="flex items-start gap-3 flex-1 min-w-0 animate-[duo-pop_0.2s_ease-out]"
              role="status"
            >
              <span
                class="size-11 shrink-0 rounded-full grid place-items-center bg-default"
                :class="currentChecked.isCorrect ? 'text-correct' : 'text-wrong'"
              >
                <UIcon
                  :name="currentChecked.isCorrect ? 'i-lucide-check' : 'i-lucide-x'"
                  class="size-6"
                />
              </span>
              <div class="min-w-0">
                <p
                  class="text-lg font-extrabold"
                  :class="currentChecked.isCorrect ? 'text-correct' : 'text-wrong'"
                >
                  {{ currentChecked.isCorrect ? praise : t('game.correctAnswer') }}
                </p>
                <p
                  v-if="!currentChecked.isCorrect && Array.isArray(currentChecked.expected) && currentChecked.expected.length && currentQuestion.type !== 'ORDER'"
                  class="text-sm font-bold text-wrong"
                >
                  {{ currentChecked.expected.join(' / ') }}
                </p>
                <p
                  v-if="currentChecked.explanation"
                  class="text-xs sm:text-sm text-toned mt-0.5"
                >
                  {{ currentChecked.explanation }}
                </p>
              </div>
            </div>

            <div
              v-else
              class="flex items-center gap-2"
            >
              <UButton
                :label="t('courses.prev')"
                icon="i-lucide-arrow-left"
                color="neutral"
                variant="outline"
                size="lg"
                :disabled="currentIdx === 0"
                data-testid="quiz-prev-btn"
                @click="currentIdx = Math.max(0, currentIdx - 1)"
              />
            </div>

            <div class="flex items-center gap-2.5 sm:ms-auto">
              <UButton
                v-if="showCheckBtn && !currentChecked"
                :label="t('quizSettings.checkBtn')"
                icon="i-lucide-check-circle"
                color="success"
                size="lg"
                class="duo-press font-extrabold min-w-36 justify-center"
                :loading="checkingId === currentQuestion.id"
                :disabled="!isAnswered(answers[currentQuestion.id])"
                data-testid="quiz-check-btn"
                @click="checkQuestion(currentQuestion)"
              />
              <UButton
                v-if="currentIdx < displayedQuestions.length - 1"
                :label="currentChecked ? t('game.continue') : t('courses.next')"
                trailing-icon="i-lucide-arrow-right"
                :color="currentChecked ? (currentChecked.isCorrect ? 'success' : 'error') : 'primary'"
                :variant="showCheckBtn && !currentChecked ? 'outline' : 'solid'"
                size="lg"
                class="duo-press font-extrabold min-w-36 justify-center"
                data-testid="quiz-next-btn"
                @click="currentIdx++"
              />
              <UButton
                v-else
                :label="t('quiz.submit')"
                icon="i-lucide-trophy"
                :color="currentChecked ? (currentChecked.isCorrect ? 'success' : 'error') : 'success'"
                size="lg"
                class="duo-press font-extrabold min-w-40 justify-center"
                :loading="submitting"
                :disabled="!canRetry"
                data-testid="quiz-submit-btn"
                @click="submit"
              />
            </div>
          </div>
        </div>
      </template>

      <!-- FULL PAGE LAYOUT (or reviewing a submitted attempt) -->
      <template v-else-if="displayedQuestions.length && (!activeResult || showReviewList)">
        <div class="flex flex-col gap-4">
          <div
            v-for="(q, idx) in displayedQuestions"
            :key="q.id"
            class="flex flex-col gap-2"
          >
            <LmsQuestionPlayer
              v-model="answers[q.id]"
              :question="q"
              :index="idx"
              :grade="gradeFor(q.id)"
              :disabled="!!activeResult || !!checkedGrades[q.id]"
            />
            <div
              v-if="!activeResult && showCheckBtn && !checkedGrades[q.id]"
              class="flex justify-end"
            >
              <UButton
                :label="t('quizSettings.checkBtn')"
                icon="i-lucide-check-circle"
                color="success"
                variant="soft"
                size="sm"
                class="font-extrabold"
                :loading="checkingId === q.id"
                :disabled="!isAnswered(answers[q.id])"
                @click="checkQuestion(q)"
              />
            </div>
          </div>
        </div>

        <!-- Bottom Gamified Finish Bar -->
        <div
          v-if="!activeResult"
          class="rounded-2xl border-2 border-accented bg-default p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <span class="text-sm font-extrabold text-toned tabular-nums">
            {{ answeredCount }} / {{ displayedQuestions.length }} {{ t('quiz.answeredShort') }}
          </span>
          <UButton
            :label="t('quiz.submit')"
            icon="i-lucide-trophy"
            color="success"
            size="lg"
            class="duo-press font-extrabold min-w-44 justify-center"
            :loading="submitting"
            :disabled="!canRetry"
            data-testid="quiz-submit-btn"
            @click="submit"
          />
        </div>
      </template>

      <UEmpty
        v-else-if="!displayedQuestions.length"
        icon="i-lucide-help-circle"
        :title="t('quiz.noQuestions')"
        variant="naked"
      />

      <!-- Previous Attempts History -->
      <div
        v-if="ex.attempts.length"
        class="rounded-2xl border-2 border-default bg-muted/40 p-3.5 flex flex-wrap items-center gap-2"
      >
        <span class="inline-flex items-center gap-1.5 text-xs font-extrabold text-muted me-1">
          <UIcon
            name="i-lucide-history"
            class="size-4"
          />
          {{ t('quiz.tabHistory') }}
        </span>
        <UButton
          v-for="(att, ai) in ex.attempts.slice(0, 6)"
          :key="att.id"
          :label="`#${ex.attempts.length - ai} · ${att.score}%${att.passed ? ' ✓' : ''}`"
          :color="activeResult?.id === att.id ? 'primary' : att.passed ? 'success' : 'neutral'"
          :variant="activeResult?.id === att.id ? 'soft' : 'outline'"
          size="xs"
          class="font-bold"
          @click="viewAttempt(att)"
        />
      </div>
    </template>
  </div>
</template>
