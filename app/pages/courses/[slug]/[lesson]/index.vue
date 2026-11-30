<script setup lang="ts">
import type { LiveLesson } from '~/components/online/Row.vue'
import type { AssignmentConfig, AssignmentSubmissionDto, CourseItemType, DripState } from '#shared/utils/lms'

/**
 * Student (and Teacher/Admin Preview) Course Item Player:
 * - Course Curriculum Outline sidebar (layouts/course.vue)
 * - Content Drip lock screen (bypassed in Teacher/Admin preview mode)
 * - Switches cleanly across Tutor LMS top-level item types:
 *   - LESSON: Video, Audio, Google Meet, rich notes, Speaking Widgets, legacy quizzes, Exam Task, PDFs
 *   - QUIZ: Interactive LmsExercisePlayer (Full Page / Single Question, Check button, Answer Showing, Preview)
 *   - ASSIGNMENT: CourseAssignmentPlayer (Attachments, Deadline, Points, Upload Limits, Resubmissions, Grading)
 */
interface LessonExerciseSummary {
  id: string
  position: number
  title: string
  instructions: string | null
  exerciseType: string
  passingScore: number
  timeLimitSeconds: number | null
  maxAttempts: number | null
  requiredForCompletion: boolean
  questionCount: number
  totalPoints: number
  attemptsUsed: number
  bestScore: number | null
  passed: boolean
  lastAttemptId: string | null
  lastScore: number | null
  lastSubmittedAt: string | null
  reviewStatus: string | null
  speakingQuestions?: any[]
}

interface LessonView {
  id: string
  itemType: CourseItemType
  moduleId: string | null
  module: { id: string, title: string, position: number } | null
  title: string
  summary: string | null
  durationMinutes: number | null
  body: string | null
  videoUrl: string | null
  audioUrl?: string | null
  files: { name: string, url: string, size: number | null }[]
  assignmentConfig: AssignmentConfig | null
  assignmentSubmissions: AssignmentSubmissionDto[]
  assignmentStats: { total: number, pending: number } | null
  primaryExercise: LessonExerciseSummary | null
  task: { test: string, skill: string, partNumber: number | null, to: string, done: boolean } | null
  live: LiveLesson | null
  exercises: LessonExerciseSummary[]
  canMarkDone: boolean
  requiredPending: number
  drip: DripState
  done: boolean
  course: { id: string, slug: string, title: string, teaches: boolean, dripMode: string }
  outline: Array<{ id: string, title: string, lessons: Array<{ id: string, itemType?: CourseItemType, title: string, done: boolean, locked: boolean }> }>
  position: number
  of: number
  prev: { id: string, itemType?: CourseItemType, title: string } | null
  next: { id: string, itemType?: CourseItemType, title: string, locked: boolean } | null
}

definePageMeta({ layout: 'course' })
const { t } = useI18n()
const route = useRoute()
const toast = useToast()
const slug = String(route.params.slug)
const refreshOutline = () => refreshNuxtData(`course-outline-${slug}`)

const { data: l, error, refresh } = await useFetch<LessonView>(() => `/api/course-lessons/${route.params.lesson}`)

const dripLocked = computed(() => {
  const err = error.value as any
  if (err?.statusCode === 403 && err?.data?.data?.code === 'DRIP_LOCKED') {
    return err.data.data.drip as DripState
  }
  return null
})

// Not in the course: to its page, which asks to enroll and then opens this lesson.
if (error.value?.statusCode === 403 && !dripLocked.value) {
  await navigateTo(`/courses/${slug}?enroll=${route.params.lesson}`)
} else if (error.value && !dripLocked.value) {
  throw createError({ statusCode: 404, statusMessage: t('courses.lessonNotFound'), fatal: true })
}

useSeoMeta({ title: () => (l.value ? `${l.value.title} · ${l.value.course.title}` : t('nav.courses')), robots: 'noindex' })

const sizeText = (n: number | null) => (n == null ? '' : n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
const taskName = computed(() => (l.value?.task ? `${skillLabel(l.value.task.skill)}${l.value.task.partNumber ? ` · ${partName(l.value.task.skill, l.value.task.partNumber)}` : ''}` : ''))

const canTakeQuiz = (ex: LessonExerciseSummary) => {
  if (!l.value) return false
  if (l.value.course.teaches) return true
  if (!ex.maxAttempts) return true
  return ex.attemptsUsed < ex.maxAttempts
}

const quizPath = (exId: string) => `/courses/${l.value!.course.slug}/${l.value!.id}/quizzes/${exId}`
const quizResultPath = (exId: string) => `/courses/${l.value!.course.slug}/${l.value!.id}/quizzes/${exId}/result`

const quizStatusBadge = (ex: LessonExerciseSummary) => {
  if (ex.passed) return { label: t('quiz.passedBadge'), icon: 'i-lucide-circle-check', color: 'success' as const }
  if (ex.reviewStatus === 'PENDING_REVIEW') return { label: t('quiz.waitingTeacher'), icon: 'i-lucide-clock', color: 'info' as const }
  if (ex.attemptsUsed > 0) return { label: t('quiz.notPassedBadge'), icon: 'i-lucide-target', color: 'warning' as const }
  return { label: t('quiz.notStarted'), icon: 'i-lucide-circle-dashed', color: 'neutral' as const }
}

const itemType = computed<CourseItemType>(() => l.value?.itemType || 'LESSON')
/** The lesson's exercises after its lecture, and the first one still to pass (the "Continue" step). */
const nextStep = computed(() => (l.value?.course.teaches ? null : quizExercises.value.find(e => !e.passed) ?? null))
const speakingExercises = computed(() => (l.value?.exercises ?? []).filter(e => e.exerciseType === 'SPEAKING'))
const quizExercises = computed(() => (l.value?.exercises ?? []).filter(e => e.exerciseType !== 'SPEAKING'))

const busy = ref(false)
async function toggleDone() {
  if (!l.value) return
  busy.value = true
  try {
    await $fetch(`/api/course-lessons/${l.value.id}/done`, { method: l.value.done ? 'DELETE' : 'POST' })
    await Promise.all([refresh(), refreshOutline(), refreshXp()])
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    busy.value = false
  }
}

async function onItemProgressChanged() {
  await Promise.all([refresh(), refreshOutline(), refreshXp()])
}
</script>

<template>
  <!-- Content Drip Lock Screen -->
  <AppPage
    v-if="dripLocked"
    :title="t('lesson.locked')"
    icon="i-lucide-lock"
  >
    <UCard
      class="max-w-lg mx-auto"
      :ui="{ body: 'p-8 text-center flex flex-col items-center gap-4' }"
    >
      <UAvatar
        icon="i-lucide-calendar-clock"
        size="xl"
        :ui="{ root: 'bg-warning/15', icon: 'text-warning' }"
      />
      <UPageHeader
        :title="dripLocked.reason === 'PREVIOUS_INCOMPLETE' ? t('lesson.previousFirst') : dripLocked.reason === 'DATE_EXPIRED' ? t('lesson.ended') : t('lesson.soon')"
        :description="dripLocked.reason === 'PREVIOUS_INCOMPLETE'
          ? t('lesson.previousText', { title: dripLocked.previousLessonTitle || t('lesson.thePrevious') })
          : dripLocked.reason === 'DATE_NOT_STARTED' && dripLocked.availableFrom
            ? t('lesson.opensAt', { date: localeDate(dripLocked.availableFrom, intlLocale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) })
            : dripLocked.reason === 'DATE_EXPIRED' && dripLocked.availableTo
              ? t('lesson.closedAt', { date: localeDate(dripLocked.availableTo, intlLocale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) })
              : undefined"
        :ui="{ root: 'border-0 py-0 text-center', container: 'items-center', title: 'text-xl sm:text-xl', description: 'text-sm mt-1.5' }"
      />
      <UPageList class="flex-row flex-wrap justify-center gap-2">
        <UButton
          v-if="dripLocked.previousLessonId"
          :to="`/courses/${slug}/${dripLocked.previousLessonId}`"
          :label="t('lesson.toPrevious')"
          icon="i-lucide-arrow-left"
        />
        <UButton
          :to="`/courses/${slug}`"
          :label="t('lesson.toCourse')"
          color="neutral"
          variant="outline"
        />
      </UPageList>
    </UCard>
  </AppPage>

  <!-- Active Course Item Player -->
  <AppPage
    v-else-if="l"
    :title="l.course.title"
    icon="i-lucide-graduation-cap"
    wide
  >
    <UContainer class="max-w-4xl px-0 flex flex-col gap-5">
      <!-- Teacher / Admin Preview Banner -->
      <UAlert
        v-if="l.course.teaches"
        color="info"
        variant="subtle"
        icon="i-lucide-eye"
        :title="t('builder.previewBannerTitle')"
        :description="t('builder.previewBannerDesc')"
        data-testid="teacher-preview-banner"
      >
        <template #actions>
          <UButton
            :to="`/courses/manage/${l.course.id}?lesson=${l.id}`"
            :label="t('builder.editThisItem')"
            icon="i-lucide-pencil"
            color="info"
            variant="soft"
            size="xs"
          />
        </template>
      </UAlert>

      <!-- Top-level QUIZ Player (Exercises) -->
      <template v-if="itemType === 'QUIZ'">
        <header class="rounded-2xl border-2 border-primary/25 bg-primary/[0.04] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div class="flex items-center gap-3.5 min-w-0">
            <span
              class="size-12 shrink-0 rounded-2xl grid place-items-center text-white shadow-[0_4px_0_0_rgba(0,0,0,0.18)]"
              :class="l.done ? 'bg-correct' : 'bg-primary'"
            >
              <UIcon
                :name="l.done ? 'i-lucide-trophy' : 'i-lucide-sparkles'"
                class="size-6"
              />
            </span>
            <div class="min-w-0">
              <p class="text-xs font-extrabold text-primary">
                {{ [l.module?.title, t('courses.lessonOf', { n: l.position, of: l.of })].filter(Boolean).join(' · ') }}
              </p>
              <h1 class="text-xl sm:text-2xl font-extrabold text-highlighted leading-snug text-balance">
                {{ l.title }}
              </h1>
              <p
                v-if="l.summary"
                class="text-xs sm:text-sm text-muted mt-0.5"
              >
                {{ l.summary }}
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <UBadge
              v-if="l.done"
              :label="t('quiz.passedBadge')"
              icon="i-lucide-circle-check"
              color="success"
              variant="soft"
              size="md"
            />
            <UButton
              v-if="l.primaryExercise && l.primaryExercise.attemptsUsed > 0"
              :to="quizResultPath(l.primaryExercise.id)"
              :label="t('quiz.viewResult')"
              icon="i-lucide-bar-chart-3"
              color="neutral"
              variant="outline"
              size="sm"
            />
          </div>
        </header>

        <LmsExercisePlayer
          v-if="l.primaryExercise"
          :exercise-id="l.primaryExercise.id"
          :preview="l.course.teaches"
          @completed="onItemProgressChanged"
        />
        <UAlert
          v-else
          color="neutral"
          variant="soft"
          icon="i-lucide-info"
          :title="t('quiz.noQuestions')"
        />
      </template>

      <!-- Top-level ASSIGNMENT Player (Quest) -->
      <template v-else-if="itemType === 'ASSIGNMENT'">
        <header class="rounded-2xl border-2 border-xp/35 bg-xp/[0.06] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div class="flex items-center gap-3.5 min-w-0">
            <span
              class="size-12 shrink-0 rounded-2xl grid place-items-center text-white shadow-[0_4px_0_0_rgba(0,0,0,0.18)]"
              :class="l.done ? 'bg-correct' : 'bg-xp'"
            >
              <UIcon
                :name="l.done ? 'i-lucide-check' : 'i-lucide-clipboard-pen'"
                class="size-6"
              />
            </span>
            <div class="min-w-0">
              <p class="text-xs font-extrabold text-amber-700 dark:text-xp">
                {{ [l.module?.title, t('courses.lessonOf', { n: l.position, of: l.of })].filter(Boolean).join(' · ') }}
              </p>
              <h1 class="text-xl sm:text-2xl font-extrabold text-highlighted leading-snug text-balance">
                {{ l.title }}
              </h1>
              <p
                v-if="l.summary"
                class="text-xs sm:text-sm text-muted mt-0.5"
              >
                {{ l.summary }}
              </p>
            </div>
          </div>

          <UBadge
            :label="t('assignment.label')"
            icon="i-lucide-clipboard-pen"
            color="warning"
            variant="subtle"
            size="md"
          />
        </header>

        <CourseAssignmentPlayer
          v-if="l.assignmentConfig"
          :course-id="l.course.id"
          :lesson-id="l.id"
          :title="l.title"
          :body="l.body"
          :files="l.files"
          :config="l.assignmentConfig"
          :submissions="l.assignmentSubmissions ?? []"
          :teaches="l.course.teaches"
          :stats="l.assignmentStats"
          @submitted="onItemProgressChanged"
        />
      </template>

      <!-- Top-level LESSON Player (Lecture / Guidebook) -->
      <template v-else>
        <header class="rounded-2xl border-2 border-accented bg-default p-5 sm:p-6 flex flex-wrap items-start justify-between gap-4">
          <div class="flex items-start gap-3.5 min-w-0">
            <span
              class="size-12 shrink-0 rounded-2xl grid place-items-center text-white shadow-[0_4px_0_0_rgba(0,0,0,0.18)]"
              :class="l.done ? 'bg-correct' : 'bg-primary'"
            >
              <UIcon
                :name="l.done ? 'i-lucide-check' : l.videoUrl ? 'i-lucide-play' : 'i-lucide-book-open'"
                class="size-6"
              />
            </span>
            <div class="min-w-0">
              <p class="text-xs font-extrabold text-muted">
                {{ [l.module?.title, t('courses.lessonOf', { n: l.position, of: l.of }), l.durationMinutes ? t('builder.minutes', { n: l.durationMinutes }) : ''].filter(Boolean).join(' · ') }}
              </p>
              <h1 class="text-2xl sm:text-3xl font-extrabold text-highlighted leading-snug text-balance mt-0.5">
                {{ l.title }}
              </h1>
              <p
                v-if="l.summary"
                class="text-sm text-muted mt-1.5"
              >
                {{ l.summary }}
              </p>
            </div>
          </div>
          <UBadge
            :label="t('duo.lecture')"
            icon="i-lucide-book-open"
            color="primary"
            variant="subtle"
            size="md"
          />
        </header>

        <!-- The lesson's steps: its lecture, then each exercise -->
        <nav
          v-if="quizExercises.length"
          class="rounded-2xl border-2 border-accented bg-default p-3 sm:p-4 overflow-x-auto"
          :aria-label="t('duo.lessonSteps')"
          data-testid="lesson-steps"
        >
          <ol class="flex items-start min-w-max">
            <li class="flex items-start">
              <div class="flex flex-col items-center gap-1 w-24 text-center">
                <span
                  class="size-10 rounded-full grid place-items-center text-white shadow-[0_3px_0_0_rgba(0,0,0,0.18)]"
                  :class="l.done ? 'bg-correct' : 'bg-primary ring-4 ring-primary/25'"
                >
                  <UIcon
                    :name="l.done ? 'i-lucide-check' : 'i-lucide-book-open'"
                    class="size-5"
                  />
                </span>
                <span class="text-[11px] font-extrabold text-highlighted leading-tight">{{ t('duo.lecture') }}</span>
              </div>
            </li>
            <li
              v-for="ex in quizExercises"
              :key="ex.id"
              class="flex items-start"
            >
              <span
                class="mt-5 h-1 w-6 sm:w-10 rounded-full shrink-0"
                :class="ex.passed ? 'bg-xp' : 'bg-accented'"
                aria-hidden="true"
              />
              <NuxtLink
                :to="quizPath(ex.id)"
                class="group flex flex-col items-center gap-1 w-24 text-center"
              >
                <span
                  class="size-10 rounded-full grid place-items-center transition-transform group-hover:-translate-y-0.5"
                  :class="ex.passed
                    ? 'bg-xp text-white shadow-[0_3px_0_0_#b45309]'
                    : nextStep?.id === ex.id
                      ? 'bg-default text-primary ring-4 ring-inset ring-primary shadow-[0_3px_0_0_var(--ui-color-primary-700)]'
                      : 'bg-default text-muted ring-2 ring-inset ring-accented'"
                >
                  <UIcon
                    :name="ex.passed ? 'i-lucide-star' : ex.attemptsUsed ? 'i-lucide-rotate-ccw' : 'i-lucide-list-checks'"
                    class="size-5"
                  />
                </span>
                <span class="text-[11px] font-extrabold text-highlighted leading-tight line-clamp-2 group-hover:text-primary">{{ ex.title }}</span>
                <span
                  v-if="ex.bestScore != null"
                  class="text-[10px] font-bold tabular-nums"
                  :class="ex.passed ? 'text-amber-700 dark:text-xp' : 'text-muted'"
                >{{ t('duo.best', { n: ex.bestScore }) }}</span>
              </NuxtLink>
            </li>
          </ol>
        </nav>

        <div
          v-if="l.videoUrl"
          class="rounded-2xl overflow-hidden border-2 border-accented"
        >
          <MediaVideoPlayer
            :src="l.videoUrl"
            :title="l.title"
          />
        </div>

        <MediaWaveAudio
          v-if="l.audioUrl"
          :src="l.audioUrl"
          :title="t('media.listen')"
        />

        <UCard
          v-if="l.live"
          :ui="{ body: 'p-0' }"
        >
          <OnlineRow :lesson="l.live" />
        </UCard>

        <!-- eslint-disable-next-line vue/no-v-html -- sanitized on the server -->
        <article
          v-if="l.body"
          class="rounded-2xl border-2 border-default bg-default p-5 sm:p-7 rich-content leading-7 text-toned"
          v-html="l.body"
        />

        <!-- Embedded WordPress-style Speaking Widgets appended directly to the lesson -->
        <template v-if="speakingExercises.length">
          <USeparator />

          <div class="flex flex-col gap-5">
            <CourseSpeakingWidget
              v-for="ex in speakingExercises"
              :key="ex.id"
              :course-id="l.course.id"
              :course-slug="l.course.slug"
              :lesson-id="l.id"
              :exercise="ex"
              :teaches="l.course.teaches"
              @changed="refresh"
            />
          </div>
        </template>

        <!-- Legacy Quizzes attached to older lessons -->
        <template v-if="quizExercises.length">
          <USeparator />

          <UPageHeader
            :title="`${t('builder.quizzes')} (${quizExercises.length})`"
            :ui="{ root: 'border-0 py-0', title: 'text-lg sm:text-xl' }"
          />

          <UPageList class="gap-4">
            <UCard
              v-for="ex in quizExercises"
              :key="ex.id"
              variant="outline"
              :ui="{
                header: 'flex flex-wrap items-start justify-between gap-3',
                body: 'flex flex-col gap-3',
                footer: 'flex flex-wrap items-center justify-between gap-2'
              }"
            >
              <template #header>
                <UUser
                  :name="ex.title"
                  :description="t(`builder.exType.${ex.exerciseType}`)"
                  :avatar="{
                    icon: ex.passed ? 'i-lucide-circle-check' : 'i-lucide-list-checks',
                    ui: ex.passed ? { root: 'bg-success/15', icon: 'text-success' } : { root: 'bg-primary/10', icon: 'text-primary' }
                  }"
                  size="md"
                />
                <UPageList class="flex-row flex-wrap items-center gap-1.5">
                  <UBadge
                    v-if="ex.requiredForCompletion"
                    :label="t('builder.required')"
                    color="warning"
                    variant="soft"
                    size="sm"
                  />
                  <UBadge
                    :label="quizStatusBadge(ex).label"
                    :icon="quizStatusBadge(ex).icon"
                    :color="quizStatusBadge(ex).color"
                    variant="soft"
                    size="sm"
                  />
                </UPageList>
              </template>

              <UAlert
                v-if="ex.instructions"
                color="neutral"
                variant="soft"
                icon="i-lucide-info"
                :description="ex.instructions"
              />

              <UPageList class="flex-row flex-wrap gap-2">
                <UBadge
                  icon="i-lucide-help-circle"
                  :label="t('quiz.questionsCount', { n: ex.questionCount })"
                  color="neutral"
                  variant="subtle"
                  size="md"
                />
                <UBadge
                  v-if="ex.totalPoints > 0"
                  icon="i-lucide-award"
                  :label="t('quiz.pointsCount', { n: ex.totalPoints })"
                  color="neutral"
                  variant="subtle"
                  size="md"
                />
                <UBadge
                  icon="i-lucide-target"
                  :label="t('quiz.passMark', { n: ex.passingScore })"
                  color="neutral"
                  variant="outline"
                  size="md"
                />
                <UBadge
                  v-if="ex.timeLimitSeconds"
                  icon="i-lucide-timer"
                  :label="t('quiz.timeLimit', { n: Math.max(1, Math.round(ex.timeLimitSeconds / 60)) })"
                  color="info"
                  variant="subtle"
                  size="md"
                />
                <UBadge
                  icon="i-lucide-repeat"
                  :label="ex.maxAttempts ? t('quiz.attempts', { n: ex.attemptsUsed, of: ex.maxAttempts }) : t('quiz.attemptsUsed', { n: ex.attemptsUsed })"
                  color="neutral"
                  variant="subtle"
                  size="md"
                />
              </UPageList>

              <template v-if="ex.bestScore !== null">
                <UPageList class="gap-1.5">
                  <UProgress
                    :model-value="ex.bestScore"
                    :color="ex.passed ? 'success' : 'warning'"
                    size="sm"
                    status
                  />
                  <UBadge
                    :label="`${t('quiz.bestScore')}: ${ex.bestScore}%`"
                    :color="ex.passed ? 'success' : 'warning'"
                    variant="subtle"
                    size="xs"
                    class="self-start"
                  />
                </UPageList>
              </template>

              <template #footer>
                <UButton
                  v-if="ex.attemptsUsed > 0"
                  :to="quizResultPath(ex.id)"
                  :label="t('quiz.viewResult')"
                  icon="i-lucide-bar-chart-3"
                  color="neutral"
                  variant="outline"
                  size="sm"
                />
                <UButton
                  :to="canTakeQuiz(ex) ? quizPath(ex.id) : undefined"
                  :disabled="!canTakeQuiz(ex)"
                  :label="ex.attemptsUsed > 0 ? t('quiz.retake') : t('quiz.start')"
                  :icon="ex.attemptsUsed > 0 ? 'i-lucide-rotate-cw' : 'i-lucide-play'"
                  trailing-icon="i-lucide-arrow-right"
                  :color="ex.passed ? 'neutral' : 'primary'"
                  :variant="ex.passed ? 'soft' : 'solid'"
                  size="sm"
                  class="ms-auto"
                />
              </template>
            </UCard>
          </UPageList>
        </template>

        <!-- Linked Exam Platform Practice Task -->
        <UCard
          v-if="l.task"
          :ui="{ body: 'p-4 flex flex-wrap items-center justify-between gap-3' }"
          data-testid="lesson-task"
        >
          <UUser
            :name="`${t('courses.taskTitle')}: ${taskName}`"
            :description="`${l.task.test}${l.task.done ? ` · ${t('courses.taskDone')}` : ''}`"
            :avatar="{
              icon: l.task.done ? 'i-lucide-circle-check' : 'i-lucide-clipboard-check',
              ui: l.task.done ? { root: 'bg-success/15', icon: 'text-success' } : { root: 'bg-primary/10', icon: 'text-primary' }
            }"
            size="md"
          />
          <UButton
            :to="l.task.to"
            :label="l.task.done ? t('courses.taskAgain') : t('courses.taskStart')"
            :color="l.task.done ? 'neutral' : 'primary'"
            :variant="l.task.done ? 'outline' : 'solid'"
            trailing-icon="i-lucide-arrow-right"
          />
        </UCard>

        <!-- Downloadable Handouts -->
        <UCard
          v-if="l.files.length"
          :ui="{ body: 'flex flex-col gap-2' }"
        >
          <template #header>
            <UUser
              :name="t('courses.files')"
              :avatar="{ icon: 'i-lucide-paperclip', ui: { root: 'bg-elevated', icon: 'text-muted' } }"
              size="sm"
            />
          </template>
          <UButton
            v-for="f in l.files"
            :key="f.url"
            :to="f.url"
            target="_blank"
            rel="noopener"
            external
            color="neutral"
            variant="outline"
            icon="i-lucide-file-text"
            trailing-icon="i-lucide-download"
            :label="sizeText(f.size) ? `${f.name} (${sizeText(f.size)})` : f.name"
            block
            :ui="{ base: 'justify-between' }"
          />
        </UCard>
      </template>

      <!-- Completion (Lecture only) & Gamified Prev/Next Step Bar -->
      <UAlert
        v-if="!l.course.teaches && itemType === 'LESSON' && !l.done && l.requiredPending > 0"
        color="warning"
        variant="subtle"
        icon="i-lucide-alert-circle"
        :title="t('quiz.requiredNote', { n: l.requiredPending })"
      />

      <div class="rounded-2xl border-2 border-accented bg-default p-4 flex flex-wrap items-center justify-between gap-3">
        <!-- Only LESSON (lecture) has manual Finish Lecture button; QUIZ & ASSIGNMENT auto-complete on pass/submit -->
        <UButton
          v-if="!l.course.teaches && itemType === 'LESSON'"
          :label="l.done ? t('courses.doneMarked') : t('duo.finishLecture')"
          :icon="l.done ? 'i-lucide-circle-check' : 'i-lucide-check'"
          color="success"
          :variant="l.done ? 'soft' : 'solid'"
          size="lg"
          :class="l.done ? 'font-extrabold' : 'duo-press font-extrabold'"
          :loading="busy"
          :disabled="!l.done && !l.canMarkDone"
          data-testid="mark-done"
          @click="toggleDone"
        />
        <div
          v-else-if="!l.course.teaches && l.done"
          class="inline-flex items-center gap-2 rounded-xl bg-correct/12 px-3 py-1.5 text-sm font-extrabold text-correct"
        >
          <UIcon
            name="i-lucide-circle-check"
            class="size-4"
          />
          <span>{{ itemType === 'QUIZ' ? t('quiz.passedBadge') : t('courses.doneMarked') }}</span>
        </div>

        <div class="flex flex-wrap items-center gap-2 ms-auto">
          <UButton
            v-if="l.prev"
            :to="`/courses/${l.course.slug}/${l.prev.id}`"
            :label="t('courses.prev')"
            icon="i-lucide-arrow-left"
            color="neutral"
            variant="ghost"
            size="md"
            class="font-bold"
          />
          <UButton
            v-if="itemType === 'LESSON' && nextStep"
            :to="quizPath(nextStep.id)"
            :label="t('duo.continueTo', { title: nextStep.title })"
            trailing-icon="i-lucide-arrow-right"
            size="md"
            class="duo-press font-extrabold"
            data-testid="continue-step"
          />
          <UButton
            v-if="l.next"
            :to="l.next.locked ? undefined : `/courses/${l.course.slug}/${l.next.id}`"
            :disabled="l.next.locked"
            :label="l.next.locked ? t('lesson.nextLocked') : t('courses.next')"
            :trailing-icon="l.next.locked ? 'i-lucide-lock' : 'i-lucide-arrow-right'"
            :color="l.done && !l.next.locked ? 'primary' : 'neutral'"
            :variant="l.done && !l.next.locked ? 'solid' : 'outline'"
            size="md"
            :class="l.done && !l.next.locked ? 'duo-press font-extrabold' : 'font-bold'"
          />
        </div>
      </div>
    </UContainer>
  </AppPage>
</template>
