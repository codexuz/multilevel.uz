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
const submitting = ref(false)
const startedAt = ref(Date.now())
const secondsLeft = ref<number | null>(null)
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

function initRun() {
  answers.value = {}
  checkedGrades.value = {}
  currentIdx.value = 0
  activeResult.value = null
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
    await refresh()
    toast.add({
      title: res.attempt.passed ? t('quiz.passedToast', { score: res.attempt.score }) : t('quiz.scoredToast', { score: res.attempt.score }),
      description: res.autoCompletedLesson ? t('quiz.lessonDone') : t('quiz.points', { got: res.attempt.earnedPoints, of: res.attempt.totalPoints }),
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
}

function pillColor(q: LmsQuestionDto, idx: number) {
  if (idx === currentIdx.value) return 'primary'
  const g = gradeFor(q.id)
  if (g) return g.isCorrect ? 'success' : 'error'
  return isAnswered(answers.value[q.id]) ? 'neutral' : 'neutral'
}
function pillVariant(q: LmsQuestionDto, idx: number) {
  if (idx === currentIdx.value) return 'solid'
  if (gradeFor(q.id)) return 'soft'
  return isAnswered(answers.value[q.id]) ? 'subtle' : 'outline'
}
</script>

<template>
  <UPageList
    class="gap-4"
    data-testid="exercise-player"
  >
    <USkeleton
      v-if="status === 'pending' && !ex"
      class="h-48 w-full rounded-2xl"
    />

    <template v-else-if="ex">
      <!-- Quiz Header Card -->
      <UCard
        variant="subtle"
        :ui="{
          header: 'flex flex-wrap items-center justify-between gap-2',
          body: 'flex flex-col gap-1.5'
        }"
      >
        <template #header>
          <UPageList class="flex-row flex-wrap gap-2">
            <UBadge
              :label="t(`builder.exType.${ex.exerciseType}`)"
              color="primary"
              variant="subtle"
              size="xs"
            />
            <UBadge
              :label="t('quiz.questionsCount', { n: displayedQuestions.length })"
              icon="i-lucide-help-circle"
              color="neutral"
              variant="subtle"
              size="xs"
            />
            <UBadge
              :label="t('quiz.passMark', { n: ex.passingScore })"
              color="neutral"
              variant="outline"
              size="xs"
            />
            <UBadge
              v-if="ex.maxAttempts"
              :label="t('quiz.attempts', { n: ex.attempts.length, of: ex.maxAttempts })"
              color="neutral"
              variant="subtle"
              size="xs"
            />
            <UBadge
              v-if="isSingleLayout"
              :label="t('quizSettings.layout.SINGLE_QUESTION')"
              icon="i-lucide-square"
              color="neutral"
              variant="outline"
              size="xs"
            />
          </UPageList>

          <UPageList class="flex-row items-center gap-2">
            <UBadge
              v-if="secondsLeft !== null && !activeResult"
              :label="fmtClock(secondsLeft)"
              icon="i-lucide-timer"
              :color="secondsLeft < 60 ? 'error' : 'info'"
              variant="soft"
              size="md"
            />
            <UButton
              v-if="activeResult && canRetry"
              :label="t('tp.tryAgain')"
              icon="i-lucide-rotate-cw"
              color="primary"
              variant="soft"
              size="sm"
              @click="initRun"
            />
          </UPageList>
        </template>

        <UPageHeader
          :title="ex.title"
          :description="ex.instructions || undefined"
          :ui="{ root: 'border-0 py-0', title: 'text-base sm:text-lg', description: 'text-xs sm:text-sm mt-0.5' }"
        />
      </UCard>

      <!-- Result Banner -->
      <UAlert
        v-if="activeResult"
        :color="activeResult.passed ? 'success' : 'warning'"
        variant="subtle"
        :icon="activeResult.passed ? 'i-lucide-trophy' : 'i-lucide-target'"
        :title="activeResult.passed ? t('quiz.passedWith', { score: activeResult.score, got: activeResult.earnedPoints, of: activeResult.totalPoints }) : t('quiz.scoredNeed', { score: activeResult.score, got: activeResult.earnedPoints, of: activeResult.totalPoints, need: ex.passingScore })"
      />

      <!-- Answer Showing Policy Notice -->
      <UAlert
        v-if="activeResult && ex.canRevealAnswers === false"
        color="neutral"
        variant="subtle"
        icon="i-lucide-eye-off"
        :title="t('quizSettings.answersHiddenNotice')"
      />

      <!-- Max attempts reached notice -->
      <UAlert
        v-if="!activeResult && !canRetry && ex.attempts.length"
        color="warning"
        variant="subtle"
        icon="i-lucide-lock"
        :title="t('quiz.maxAttemptsReached', { n: ex.maxAttempts })"
      />

      <!-- SINGLE QUESTION LAYOUT (Prev / Check / Next) -->
      <template v-if="displayedQuestions.length && isSingleLayout && !activeResult">
        <div class="flex flex-col gap-3">
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span class="font-semibold text-highlighted">
              {{ t('quizSettings.questionOf', { n: currentIdx + 1, total: displayedQuestions.length }) }}
            </span>
            <span class="tabular-nums">{{ answeredCount }}/{{ displayedQuestions.length }} {{ t('quiz.answeredShort') }}</span>
          </div>
          <UProgress
            :model-value="Math.round(((currentIdx + 1) / displayedQuestions.length) * 100)"
            size="xs"
          />
          <div class="flex flex-wrap gap-1.5">
            <UButton
              v-for="(q, idx) in displayedQuestions"
              :key="q.id"
              :label="String(idx + 1)"
              size="xs"
              square
              :color="pillColor(q, idx)"
              :variant="pillVariant(q, idx)"
              @click="currentIdx = idx"
            />
          </div>
        </div>

        <div
          v-if="currentQuestion"
          class="flex flex-col gap-3"
        >
          <LmsQuestionPlayer
            :key="currentQuestion.id"
            v-model="answers[currentQuestion.id]"
            :question="currentQuestion"
            :index="currentIdx"
            :grade="gradeFor(currentQuestion.id)"
            :disabled="!!activeResult || !!checkedGrades[currentQuestion.id]"
          />

          <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
            <UButton
              :label="t('courses.prev')"
              icon="i-lucide-arrow-left"
              color="neutral"
              variant="outline"
              :disabled="currentIdx === 0"
              data-testid="quiz-prev-btn"
              @click="currentIdx = Math.max(0, currentIdx - 1)"
            />

            <div class="flex items-center gap-2">
              <UButton
                v-if="showCheckBtn && !checkedGrades[currentQuestion.id]"
                :label="t('quizSettings.checkBtn')"
                icon="i-lucide-check-circle"
                color="info"
                variant="soft"
                :loading="checkingId === currentQuestion.id"
                :disabled="!isAnswered(answers[currentQuestion.id])"
                data-testid="quiz-check-btn"
                @click="checkQuestion(currentQuestion)"
              />
              <UButton
                v-if="currentIdx < displayedQuestions.length - 1"
                :label="t('courses.next')"
                trailing-icon="i-lucide-arrow-right"
                data-testid="quiz-next-btn"
                @click="currentIdx++"
              />
              <UButton
                v-else
                :label="t('quiz.submit')"
                icon="i-lucide-check-check"
                color="primary"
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
      <template v-else-if="displayedQuestions.length">
        <UPageList class="gap-3.5">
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
                color="info"
                variant="soft"
                size="xs"
                :loading="checkingId === q.id"
                :disabled="!isAnswered(answers[q.id])"
                @click="checkQuestion(q)"
              />
            </div>
          </div>
        </UPageList>

        <UPageList
          v-if="!activeResult"
          class="flex-row items-center justify-end gap-2"
        >
          <UButton
            :label="t('quiz.submit')"
            icon="i-lucide-check-check"
            size="md"
            :loading="submitting"
            :disabled="!canRetry"
            data-testid="quiz-submit-btn"
            @click="submit"
          />
        </UPageList>
      </template>

      <UEmpty
        v-else
        icon="i-lucide-help-circle"
        :title="t('quiz.noQuestions')"
        variant="naked"
      />

      <!-- Previous Attempts History -->
      <template v-if="ex.attempts.length">
        <USeparator />
        <UPageList class="flex-row flex-wrap items-center gap-2">
          <UBadge
            :label="t('quiz.tabHistory')"
            icon="i-lucide-history"
            color="neutral"
            variant="subtle"
            size="sm"
          />
          <UButton
            v-for="(att, ai) in ex.attempts.slice(0, 6)"
            :key="att.id"
            :label="`#${ex.attempts.length - ai} · ${att.score}%${att.passed ? ' ✓' : ''}`"
            :color="activeResult?.id === att.id ? 'primary' : att.passed ? 'success' : 'neutral'"
            :variant="activeResult?.id === att.id ? 'soft' : 'outline'"
            size="xs"
            @click="viewAttempt(att)"
          />
        </UPageList>
      </template>
    </template>
  </UPageList>
</template>
