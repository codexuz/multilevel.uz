<script setup lang="ts">
import type { CourseCard } from '~/components/course/Card.vue'
import type { AssignmentConfig, CourseItemType, DripMode, DripState } from '#shared/utils/lms'

/**
 * Duolingo-style gamified course hub:
 * - Colorful Unit banners + winding 3D stepping-stone path (Lesson/Lecture, Quiz, Assignment)
 * - Floating START callout above the active next node, golden/emerald completed badges, and a Path/List toggle
 * - Right sidebar with Streak/XP HUD, glossy progress bar, Continue CTA (or Teacher Preview/Edit), and course info
 *   (Enroll lives on the Course Card in /courses, not inside this page.)
 */
definePageMeta({ guestLayout: true })

interface LessonRow {
  id: string
  moduleId: string | null
  position: number
  itemType?: CourseItemType
  title: string
  summary: string | null
  durationMinutes: number | null
  exerciseCount: number
  quizQuestionCount?: number
  assignmentConfig?: AssignmentConfig | null
  has: { text: boolean, video: boolean, audio?: boolean, task: boolean, files: boolean, live: boolean, exercises: boolean }
  /** A lesson's exercises, in order, with the learner's best score. */
  steps?: ExerciseStep[]
  quizBest?: number | null
  done: boolean
  taskDone: boolean
  drip: DripState
}
interface ExerciseStep { id: string, title: string, exerciseType: string, questionCount: number, best: number | null, passed: boolean }
interface ModuleView {
  id: string
  position: number
  title: string
  description: string | null
  dripMode: string | null
  availableFrom: string | null
  availableTo: string | null
  lessons: LessonRow[]
}
interface CourseView extends Omit<CourseCard, 'lessons'> {
  coverUrl: string | null
  description: string | null
  introVideoUrl: string | null
  outcomes: string[]
  requirements: string[]
  audience: string[]
  totalMinutes: number
  lessonCount?: number
  quizCount?: number
  assignmentCount?: number
  exerciseTotal: number
  speakingCount?: number
  dripMode: DripMode
  dripStartAt: string | null
  dripEndAt: string | null
  access: { teaches: boolean, see: boolean, learn: boolean, enrolled: boolean, canEnroll: boolean }
  modules: ModuleView[]
  lessons: LessonRow[]
}

const { t, locale } = useI18n()
const route = useRoute()
const toast = useToast()
const { loggedIn } = useMe()
const { xp } = useXp()
const slug = String(route.params.slug)
const { data: c, error, refresh } = await useFetch<CourseView>(`/api/courses/${slug}`)
if (error.value || !c.value) throw createError({ statusCode: 404, statusMessage: t('courses.notFound'), fatal: true })

useSeoMeta({
  title: () => c.value!.title,
  description: () => c.value!.summary || t('courses.seoCourse', { title: c.value!.title }),
  ogTitle: () => c.value!.title,
  ogDescription: () => c.value!.summary || t('courses.seoCourse', { title: c.value!.title }),
  robots: () => (c.value!.visibility === 'PUBLIC' && c.value!.published ? undefined : 'noindex')
})

const playable = computed(() => !!(youtubeId(c.value!.introVideoUrl) || isVideoFile(c.value!.introVideoUrl) || videoEmbed(c.value!.introVideoUrl)))
const duration = (min: number) => (min >= 60 ? t('builder.hoursMinutes', { h: Math.floor(min / 60), m: min % 60 }) : t('builder.minutes', { n: min }))
const lessonTotal = computed(() => c.value!.lessonCount ?? c.value!.lessons.filter(l => (l.itemType ?? 'LESSON') === 'LESSON').length)
const quizTotal = computed(() => (c.value!.quizCount ?? 0) || c.value!.exerciseTotal)
const assignmentTotal = computed(() => c.value!.assignmentCount ?? 0)

const includes = computed(() => [
  lessonTotal.value ? { icon: 'i-lucide-book-open', label: t('courses.lessons', { n: lessonTotal.value }, lessonTotal.value) } : null,
  quizTotal.value ? { icon: 'i-lucide-sparkles', label: t('builder.quizCount', { n: quizTotal.value }, quizTotal.value) } : null,
  assignmentTotal.value ? { icon: 'i-lucide-clipboard-pen', label: t('assignment.count', { n: assignmentTotal.value }, assignmentTotal.value) } : null,
  c.value!.totalMinutes ? { icon: 'i-lucide-clock', label: t('coursePage.totalTime', { time: duration(c.value!.totalMinutes) }) } : null,
  c.value!.speakingCount ? { icon: 'i-lucide-mic', label: t('speakingStudio.includesCount', { n: c.value!.speakingCount }) } : null,
  c.value!.lessons.some(l => l.has.live) ? { icon: 'i-lucide-video', label: t('coursePage.liveClasses') } : null,
  c.value!.lessons.some(l => l.has.files) ? { icon: 'i-lucide-paperclip', label: t('coursePage.downloads') } : null,
  { icon: 'i-lucide-calendar-clock', label: t(`builder.drip.${c.value!.dripMode ?? 'ALWAYS_OPEN'}`) },
  c.value!.visibility === 'PUBLIC' ? { icon: 'i-lucide-users', label: t('courses.learners', { n: c.value!.learners }, c.value!.learners) } : null
].filter(Boolean) as { icon: string, label: string }[])

const topicLabel = (m: ModuleView, i: number) => (m.id === '__ungrouped__' ? t(c.value!.modules.length > 1 ? 'builder.outsideTopicsTitle' : 'courses.lessonsTitle') : t('builder.topicN', { n: i + 1 }))

const done = computed(() => c.value!.lessons.filter(l => l.done).length)
const progress = computed(() => (c.value!.lessons.length ? Math.round(done.value / c.value!.lessons.length * 100) : 0))
const nextLesson = computed(() => c.value!.lessons.find(l => !l.done && !l.drip.locked) ?? c.value!.lessons.find(l => !l.drip.locked) ?? c.value!.lessons[0] ?? null)
const firstPreviewLesson = computed(() => c.value!.lessons[0] ?? null)

const viewMode = ref<'path' | 'list'>('path')
const folded = ref<Record<string, boolean>>({})
const toggle = (id: string) => (folded.value[id] = !folded.value[id])
const showAbout = ref(false)

/** Vibrant Duolingo unit banner themes cycling per module. */
const UNIT_THEMES = [
  { banner: 'bg-emerald-600 border-emerald-700', node: 'bg-emerald-500 shadow-[0_6px_0_0_#15803d] text-white', step: 'bg-default ring-4 ring-inset ring-emerald-500 shadow-[0_4px_0_0_#15803d] text-emerald-600', ring: 'ring-emerald-400/45', accent: 'text-emerald-600 dark:text-emerald-400' },
  { banner: 'bg-indigo-600 border-indigo-700', node: 'bg-indigo-500 shadow-[0_6px_0_0_#4338ca] text-white', step: 'bg-default ring-4 ring-inset ring-indigo-500 shadow-[0_4px_0_0_#4338ca] text-indigo-600', ring: 'ring-indigo-400/45', accent: 'text-indigo-600 dark:text-indigo-400' },
  { banner: 'bg-sky-600 border-sky-700', node: 'bg-sky-500 shadow-[0_6px_0_0_#0369a1] text-white', step: 'bg-default ring-4 ring-inset ring-sky-500 shadow-[0_4px_0_0_#0369a1] text-sky-600', ring: 'ring-sky-400/45', accent: 'text-sky-600 dark:text-sky-400' },
  { banner: 'bg-amber-500 border-amber-600', node: 'bg-amber-500 shadow-[0_6px_0_0_#b45309] text-white', step: 'bg-default ring-4 ring-inset ring-amber-500 shadow-[0_4px_0_0_#b45309] text-amber-600', ring: 'ring-amber-400/45', accent: 'text-amber-600 dark:text-amber-400' },
  { banner: 'bg-rose-600 border-rose-700', node: 'bg-rose-500 shadow-[0_6px_0_0_#be123c] text-white', step: 'bg-default ring-4 ring-inset ring-rose-500 shadow-[0_4px_0_0_#be123c] text-rose-600', ring: 'ring-rose-400/45', accent: 'text-rose-600 dark:text-rose-400' }
] as const

const themeFor = (idx: number) => UNIT_THEMES[idx % UNIT_THEMES.length]!

/** Gentle winding S-curve offsets along the learning path. */
const PATH_OFFSETS = ['0px', '42px', '64px', '32px', '-24px', '-56px', '-36px', '12px'] as const
const pathOffset = (idx: number) => PATH_OFFSETS[idx % PATH_OFFSETS.length]!

/**
 * The path of a unit, stone by stone: each lesson (its lecture), then its exercises as smaller stones,
 * so the way reads unit → lesson → exercises. A quiz or assignment item is one stone.
 */
type PathStone = { kind: 'item', l: LessonRow } | { kind: 'step', l: LessonRow, st: ExerciseStep, last: boolean }
function stonesOf(mod: ModuleView): PathStone[] {
  return mod.lessons.flatMap((l): PathStone[] => [
    { kind: 'item', l },
    ...(l.itemType === 'LESSON' ? (l.steps ?? []) : []).map((st, i, all) => ({ kind: 'step' as const, l, st, last: i === all.length - 1 }))
  ])
}
/** Stones done in a unit (lessons done, exercises passed) out of all of them. */
function unitProgress(mod: ModuleView) {
  const stones = stonesOf(mod)
  const done = stones.filter(x => (x.kind === 'item' ? x.l.done : x.st.passed)).length
  return { done, total: stones.length, pct: stones.length ? Math.round((done / stones.length) * 100) : 0 }
}
const stepPath = (l: LessonRow, st: ExerciseStep) => `/courses/${c.value!.slug}/${l.id}/quizzes/${st.id}`
function stepIcon(l: LessonRow, st: ExerciseStep) {
  if (st.passed) return 'i-lucide-star'
  if (isLocked(l)) return 'i-lucide-lock'
  if (st.exerciseType === 'SPEAKING') return 'i-lucide-mic'
  return st.exerciseType === 'QUIZ' ? 'i-lucide-list-checks' : 'i-lucide-dumbbell'
}
function stepSurface(l: LessonRow, st: ExerciseStep, modIdx: number) {
  if (st.passed) return 'bg-xp shadow-[0_4px_0_0_#b45309] text-white'
  if (isLocked(l)) return 'bg-accented shadow-[0_4px_0_0_var(--ui-border-accented)] text-dimmed'
  return themeFor(modIdx).step
}

const isLocked = (l: LessonRow) => !c.value!.access.learn || (l.drip.locked && !c.value!.access.teaches)
const isCurrentNode = (l: LessonRow) => c.value!.access.learn && !c.value!.access.teaches && nextLesson.value?.id === l.id && !l.done

function nodeIcon(l: LessonRow) {
  if (l.done) return l.itemType === 'QUIZ' ? 'i-lucide-trophy' : 'i-lucide-check'
  if (isLocked(l)) return 'i-lucide-lock'
  if (l.itemType === 'QUIZ') return 'i-lucide-sparkles'
  if (l.itemType === 'ASSIGNMENT') return 'i-lucide-clipboard-pen'
  if (l.has.video) return 'i-lucide-play'
  if (l.has.audio) return 'i-lucide-audio-lines'
  return 'i-lucide-book-open'
}

function nodeSurfaceClass(l: LessonRow, modIdx: number) {
  if (l.done) {
    return l.itemType === 'QUIZ' || l.itemType === 'ASSIGNMENT'
      ? 'bg-xp shadow-[0_6px_0_0_#b45309] text-white'
      : 'bg-correct shadow-[0_6px_0_0_#1e7e34] text-white'
  }
  if (isLocked(l)) {
    return 'bg-accented shadow-[0_6px_0_0_var(--ui-border-accented)] text-dimmed'
  }
  if (l.itemType === 'ASSIGNMENT') {
    return 'bg-amber-500 shadow-[0_6px_0_0_#b45309] text-white'
  }
  return themeFor(modIdx).node
}

// Fallback modal if an unenrolled visitor opens a direct course link and clicks a locked stepping stone
const busy = ref(false)
const enrollFor = ref<LessonRow | null>(null)
const enrollOpen = computed({ get: () => !!enrollFor.value, set: (v: boolean) => { if (!v) enrollFor.value = null } })
const lessonPath = (l: LessonRow) => `/courses/${c.value!.slug}/${l.id}`

function openLesson(l: LessonRow) {
  if (c.value!.access.learn) return navigateTo(lessonPath(l))
  enrollFor.value = l
}

async function enroll() {
  busy.value = true
  try {
    await $fetch(`/api/courses/${c.value!.id}/enroll`, { method: 'POST' })
    await refresh()
    toast.add({ title: t('courses.enrolled'), color: 'success' })
    const target = enrollFor.value
    enrollFor.value = null
    if (target) await navigateTo(`/courses/${c.value!.slug}/${target.id}`)
  } catch (e) {
    toast.add({ title: t('courses.notEnrolled'), description: errorMessage(e), color: 'error' })
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  const want = typeof route.query.enroll === 'string' ? c.value!.lessons.find(l => l.id === route.query.enroll) : null
  if (want && !c.value!.access.learn) enrollFor.value = want
})

const { confirm } = useDialogs()
async function leave() {
  if (!await confirm({ title: t('courses.leaveSure'), confirmLabel: t('courses.leave') })) return
  await $fetch(`/api/courses/${c.value!.id}/enroll`, { method: 'DELETE' }).catch(() => {})
  await refresh()
}

const fmtDate = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : localeDate(d, locale.value, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
function lockLabel(drip: DripState): string {
  if (drip.reason === 'DATE_NOT_STARTED' && drip.availableFrom) return t('builder.opensOn', { date: fmtDate(drip.availableFrom) })
  if (drip.reason === 'DATE_EXPIRED') return t('coursePage.closed')
  if (drip.reason === 'PREVIOUS_INCOMPLETE') return t('coursePage.afterPrevious')
  return t('coursePage.locked')
}
</script>

<template>
  <AppPage
    :title="c!.title"
    icon="i-lucide-graduation-cap"
    back="/courses"
  >
    <template #actions>
      <UButton
        v-if="c!.access.teaches && firstPreviewLesson"
        :to="`/courses/${c!.slug}/${firstPreviewLesson.id}`"
        :label="t('builder.previewCourse')"
        icon="i-lucide-eye"
        color="primary"
        variant="soft"
      />
      <UButton
        v-if="c!.access.teaches"
        :to="`/courses/manage/${c!.id}`"
        :label="t('courses.edit')"
        icon="i-lucide-pencil"
        color="neutral"
        variant="outline"
      />
    </template>

    <div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_21rem] items-start w-full max-w-6xl">
      <!-- Main Column: Course Hero + Duolingo Winding Learning Path -->
      <div class="flex flex-col gap-7 min-w-0">
        <!-- Compact Course Banner -->
        <header class="rounded-2xl border-2 border-accented bg-default p-5 sm:p-6 flex flex-col gap-4">
          <div class="flex flex-wrap items-center gap-2">
            <UBadge
              v-if="c!.exam"
              :label="examLabel(c!.exam)"
              color="primary"
              variant="subtle"
            />
            <UBadge
              v-if="c!.level"
              :label="c!.level"
              color="neutral"
              variant="outline"
            />
            <UBadge
              v-if="c!.visibility === 'PRIVATE'"
              :label="t('courses.forStudents')"
              icon="i-lucide-lock"
              color="neutral"
              variant="outline"
            />
            <div
              v-if="c!.teacher"
              class="ms-auto flex items-center gap-2 text-xs font-bold text-muted"
            >
              <UAvatar
                :src="c!.teacher.avatarUrl ?? undefined"
                :alt="c!.teacher.name"
                size="2xs"
              />
              <span>{{ c!.teacher.name }}</span>
            </div>
          </div>

          <div>
            <h1 class="text-2xl sm:text-3xl font-extrabold text-highlighted text-balance leading-tight">
              {{ c!.title }}
            </h1>
            <p
              v-if="c!.summary"
              class="text-toned text-sm sm:text-base mt-1.5 text-pretty max-w-[65ch]"
            >
              {{ c!.summary }}
            </p>
          </div>

          <MediaVideoPlayer
            v-if="c!.introVideoUrl && playable"
            :src="c!.introVideoUrl"
            :title="c!.title"
            :poster="c!.coverUrl"
          />

          <div
            v-if="c!.outcomes.length || c!.description || c!.requirements.length || c!.audience.length"
            class="flex flex-wrap items-center gap-2"
          >
            <UButton
              :label="showAbout ? t('duo.hideOverview') : t('duo.courseOverview')"
              :icon="showAbout ? 'i-lucide-chevron-up' : 'i-lucide-info'"
              color="neutral"
              variant="soft"
              size="xs"
              class="font-bold"
              @click="showAbout = !showAbout"
            />
          </div>

          <!-- Collapsible About / Outcomes / Requirements -->
          <div
            v-if="showAbout"
            class="pt-3 border-t border-default flex flex-col gap-5"
          >
            <div
              v-if="c!.outcomes.length"
              data-testid="outcomes"
            >
              <h2 class="text-sm font-extrabold text-highlighted mb-2.5">
                {{ t('builder.outcomes') }}
              </h2>
              <ul class="grid gap-x-5 gap-y-2 sm:grid-cols-2 text-sm">
                <li
                  v-for="o in c!.outcomes"
                  :key="o"
                  class="flex gap-2 text-toned"
                >
                  <UIcon
                    name="i-lucide-check"
                    class="size-4 text-correct shrink-0 mt-0.5"
                  />{{ o }}
                </li>
              </ul>
            </div>

            <!-- eslint-disable-next-line vue/no-v-html -- sanitized on the server -->
            <div
              v-if="c!.description"
              class="rich-content text-sm leading-7 max-w-[70ch] text-toned"
              v-html="c!.description"
            />

            <div
              v-if="c!.requirements.length || c!.audience.length"
              class="grid gap-5 sm:grid-cols-2 text-sm"
            >
              <div v-if="c!.requirements.length">
                <h3 class="font-extrabold text-highlighted mb-2">
                  {{ t('builder.requirements') }}
                </h3>
                <ul class="flex flex-col gap-1.5 text-toned">
                  <li
                    v-for="r in c!.requirements"
                    :key="r"
                    class="flex gap-2"
                  >
                    <UIcon
                      name="i-lucide-dot"
                      class="size-4 shrink-0 text-muted mt-0.5"
                    />{{ r }}
                  </li>
                </ul>
              </div>
              <div v-if="c!.audience.length">
                <h3 class="font-extrabold text-highlighted mb-2">
                  {{ t('builder.audience') }}
                </h3>
                <ul class="flex flex-col gap-1.5 text-toned">
                  <li
                    v-for="a in c!.audience"
                    :key="a"
                    class="flex gap-2"
                  >
                    <UIcon
                      name="i-lucide-dot"
                      class="size-4 shrink-0 text-muted mt-0.5"
                    />{{ a }}
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </header>

        <!-- DUOLINGO LEARNING PATH -->
        <section class="flex flex-col gap-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-lg font-extrabold text-highlighted">
                {{ t('duo.learningPath') }}
              </h2>
              <p class="text-xs font-bold text-muted">
                {{ [
                  lessonTotal ? t('courses.lessons', { n: lessonTotal }, lessonTotal) : null,
                  quizTotal ? t('builder.quizCount', { n: quizTotal }, quizTotal) : null,
                  assignmentTotal ? t('assignment.count', { n: assignmentTotal }, assignmentTotal) : null
                ].filter(Boolean).join(' · ') }}
              </p>
            </div>

            <div class="inline-flex rounded-xl border-2 border-accented bg-default p-0.5">
              <UButton
                :label="t('duo.pathView')"
                icon="i-lucide-route"
                size="xs"
                :color="viewMode === 'path' ? 'primary' : 'neutral'"
                :variant="viewMode === 'path' ? 'soft' : 'ghost'"
                class="font-bold"
                @click="viewMode = 'path'"
              />
              <UButton
                :label="t('duo.listView')"
                icon="i-lucide-list"
                size="xs"
                :color="viewMode === 'list' ? 'primary' : 'neutral'"
                :variant="viewMode === 'list' ? 'soft' : 'ghost'"
                class="font-bold"
                @click="viewMode = 'list'"
              />
            </div>
          </div>

          <template v-if="c!.modules.length">
            <!-- PATH VIEW: Colorful Unit Banners + Winding 3D Stepping Stones -->
            <div
              v-if="viewMode === 'path'"
              class="flex flex-col gap-8"
              data-testid="duolingo-path"
            >
              <section
                v-for="(mod, mIdx) in c!.modules"
                :key="mod.id"
                class="flex flex-col gap-6"
              >
                <!-- Vibrant Unit Header Banner -->
                <div
                  class="rounded-2xl border-b-4 px-5 py-4 text-white flex flex-wrap items-center justify-between gap-3"
                  :class="themeFor(mIdx).banner"
                >
                  <div class="min-w-0 flex-1">
                    <p class="text-xs font-extrabold uppercase tracking-wider text-white/80">
                      {{ topicLabel(mod, mIdx) }}
                    </p>
                    <h3 class="text-lg sm:text-xl font-extrabold leading-snug">
                      {{ mod.title === 'Additional Lessons' || mod.title === 'Course Lessons' ? topicLabel(mod, mIdx) : mod.title }}
                    </h3>
                    <p
                      v-if="mod.description"
                      class="text-xs sm:text-sm text-white/85 mt-0.5"
                    >
                      {{ mod.description }}
                    </p>
                  </div>
                  <span class="inline-flex items-center gap-1.5 rounded-xl bg-white/18 px-3 py-1.5 text-xs font-extrabold tabular-nums shrink-0">
                    <UIcon
                      name="i-lucide-star"
                      class="size-3.5"
                    />
                    <template v-if="c!.access.learn">{{ unitProgress(mod).done }}/{{ unitProgress(mod).total }}</template>
                    <template v-else>{{ t('builder.itemsCount', { n: mod.lessons.length }) }}</template>
                  </span>
                  <div
                    v-if="c!.access.learn && unitProgress(mod).total"
                    class="basis-full h-2 rounded-full bg-black/15 overflow-hidden"
                    role="progressbar"
                    :aria-valuenow="unitProgress(mod).pct"
                    aria-valuemin="0"
                    aria-valuemax="100"
                  >
                    <div
                      class="h-full rounded-full bg-white/85 transition-[width] duration-500"
                      :style="{ width: `${unitProgress(mod).pct}%` }"
                    />
                  </div>
                </div>

                <!-- Winding Stepping-Stone Nodes -->
                <p
                  v-if="!mod.lessons.length"
                  class="text-center text-sm font-bold text-muted py-2"
                >
                  {{ t('duo.unitSoon') }}
                </p>
                <ol
                  v-else
                  class="flex flex-col items-center gap-6 py-2"
                >
                  <li
                    v-for="(stone, sIdx) in stonesOf(mod)"
                    :key="stone.kind === 'item' ? stone.l.id : stone.st.id"
                    class="relative flex flex-col items-center w-full max-w-md"
                  >
                    <!-- An exercise of the lesson above: a smaller stone -->
                    <div
                      v-if="stone.kind === 'step'"
                      class="flex flex-col items-center gap-1.5 transition-transform"
                      :style="{ transform: `translateX(${pathOffset(sIdx)})` }"
                      data-testid="path-step"
                    >
                      <component
                        :is="c!.access.learn && !isLocked(stone.l) ? resolveComponent('NuxtLink') : 'button'"
                        :to="c!.access.learn && !isLocked(stone.l) ? stepPath(stone.l, stone.st) : undefined"
                        :type="c!.access.learn && !isLocked(stone.l) ? undefined : 'button'"
                        class="duo-node size-13 sm:size-14 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
                        :class="stepSurface(stone.l, stone.st, mIdx)"
                        :aria-label="stone.st.title"
                        @click="c!.access.learn ? undefined : openLesson(stone.l)"
                      >
                        <UIcon
                          :name="stepIcon(stone.l, stone.st)"
                          class="size-6"
                        />
                      </component>
                      <p
                        class="text-xs font-extrabold leading-snug line-clamp-2 text-center max-w-48"
                        :class="isLocked(stone.l) ? 'text-muted' : 'text-highlighted'"
                      >
                        {{ stone.st.title }}
                      </p>
                      <p class="flex items-center gap-1.5 text-[11px] font-bold text-muted -mt-1">
                        <span v-if="stone.st.questionCount">{{ t('quiz.questionsCount', { n: stone.st.questionCount }) }}</span>
                        <span
                          v-if="stone.st.best != null"
                          class="rounded-md px-1.5 py-0.5 tabular-nums"
                          :class="stone.st.passed ? 'bg-xp/18 text-amber-700 dark:text-xp' : 'bg-elevated text-toned'"
                        >{{ t('duo.best', { n: stone.st.best }) }}</span>
                      </p>
                    </div>
                    <div
                      v-else
                      class="flex flex-col items-center gap-2.5 transition-transform"
                      :style="{ transform: `translateX(${pathOffset(sIdx)})` }"
                    >
                      <template
                        v-for="l in [stone.l]"
                        :key="l.id"
                      >
                        <!-- Floating START bubble on the active next node -->
                        <span
                          v-if="isCurrentNode(l)"
                          class="relative rounded-xl border-2 border-accented bg-default px-3.5 py-1 text-xs font-extrabold uppercase tracking-wide shadow-sm animate-[duo-float_1.8s_ease-in-out_infinite]"
                          :class="themeFor(mIdx).accent"
                        >
                          {{ done > 0 ? t('duo.continueBubble') : t('duo.startBubble') }}
                          <span class="absolute left-1/2 -bottom-1.5 -translate-x-1/2 size-2.5 rotate-45 bg-default border-r-2 border-b-2 border-accented" />
                        </span>

                        <!-- 3D Circular Stepping-Stone Button -->
                        <component
                          :is="c!.access.learn ? resolveComponent('NuxtLink') : 'button'"
                          :to="c!.access.learn ? lessonPath(l) : undefined"
                          :type="c!.access.learn ? undefined : 'button'"
                          class="duo-node size-17 sm:size-19 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
                          :class="[nodeSurfaceClass(l, mIdx), isCurrentNode(l) ? `ring-8 ${themeFor(mIdx).ring}` : '']"
                          data-testid="lesson-row"
                          @click="c!.access.learn ? undefined : openLesson(l)"
                        >
                          <UIcon
                            :name="nodeIcon(l)"
                            class="size-7 sm:size-8"
                          />
                        </component>

                        <!-- Crisp Node Title & Type Pill -->
                        <component
                          :is="c!.access.learn ? resolveComponent('NuxtLink') : 'button'"
                          :to="c!.access.learn ? lessonPath(l) : undefined"
                          :type="c!.access.learn ? undefined : 'button'"
                          class="text-center max-w-56 sm:max-w-64 group cursor-pointer"
                          @click="c!.access.learn ? undefined : openLesson(l)"
                        >
                          <p
                            class="text-sm font-extrabold leading-snug line-clamp-2 group-hover:text-primary transition-colors"
                            :class="isLocked(l) ? 'text-muted' : 'text-highlighted'"
                          >
                            {{ l.title }}
                          </p>
                          <p class="mt-0.5 flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-bold text-muted">
                            <span
                              class="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5"
                              :class="l.itemType === 'QUIZ' ? 'bg-primary/12 text-primary' : l.itemType === 'ASSIGNMENT' ? 'bg-xp/18 text-amber-700 dark:text-xp' : 'bg-elevated text-toned'"
                            >
                              {{ l.itemType === 'QUIZ' ? t('builder.quiz') : l.itemType === 'ASSIGNMENT' ? t('assignment.label') : t('duo.lecture') }}
                            </span>
                            <span v-if="l.itemType === 'QUIZ' && l.quizQuestionCount">{{ t('quiz.questionsCount', { n: l.quizQuestionCount }) }}</span>
                            <span v-else-if="l.itemType === 'ASSIGNMENT' && l.assignmentConfig?.totalPoints">{{ t('assignment.pointsBadge', { n: l.assignmentConfig.totalPoints }) }}</span>
                            <span v-else-if="l.durationMinutes">{{ duration(l.durationMinutes) }}</span>
                            <span
                              v-if="l.drip.locked && c!.access.learn && !c!.access.teaches"
                              class="text-warning"
                            >{{ lockLabel(l.drip) }}</span>
                          </p>
                        </component>
                      </template>
                    </div>
                  </li>
                </ol>
              </section>
            </div>

            <!-- LIST VIEW: Compact Foldable Outline -->
            <div
              v-else
              class="rounded-2xl border-2 border-accented divide-y divide-default overflow-hidden bg-default"
            >
              <section
                v-for="(mod, mIdx) in c!.modules"
                :key="mod.id"
              >
                <button
                  type="button"
                  class="w-full flex items-center gap-3 px-4 py-3.5 bg-muted hover:bg-elevated/60 transition-colors text-start cursor-pointer"
                  :aria-expanded="!folded[mod.id]"
                  @click="toggle(mod.id)"
                >
                  <UIcon
                    name="i-lucide-chevron-right"
                    class="size-4 text-muted transition-transform duration-200 shrink-0"
                    :class="folded[mod.id] ? '' : 'rotate-90'"
                  />
                  <div class="flex-1 min-w-0">
                    <p class="text-xs font-bold text-muted">
                      {{ topicLabel(mod, mIdx) }}
                    </p>
                    <p class="font-extrabold text-highlighted truncate">
                      {{ mod.title === 'Additional Lessons' || mod.title === 'Course Lessons' ? topicLabel(mod, mIdx) : mod.title }}
                    </p>
                  </div>
                  <span class="text-xs font-bold text-muted tabular-nums shrink-0">
                    <template v-if="c!.access.learn">{{ mod.lessons.filter(l => l.done).length }}/</template>{{ t('builder.itemsCount', { n: mod.lessons.length }) }}
                  </span>
                </button>
                <ol
                  v-if="!folded[mod.id] && mod.lessons.length"
                  class="py-1"
                >
                  <li
                    v-for="l in mod.lessons"
                    :key="l.id"
                  >
                    <component
                      :is="c!.access.learn ? resolveComponent('NuxtLink') : 'button'"
                      :to="c!.access.learn ? lessonPath(l) : undefined"
                      :type="c!.access.learn ? undefined : 'button'"
                      class="w-full flex items-center gap-3 px-4 py-2.5 text-start cursor-pointer hover:bg-elevated/50"
                      data-testid="lesson-row"
                      @click="c!.access.learn ? undefined : openLesson(l)"
                    >
                      <span
                        class="size-8 shrink-0 rounded-full grid place-items-center text-xs font-extrabold"
                        :class="l.done ? 'bg-correct text-white' : l.itemType === 'QUIZ' ? 'bg-primary/15 text-primary' : l.itemType === 'ASSIGNMENT' ? 'bg-xp/20 text-amber-700 dark:text-xp' : 'bg-elevated text-toned'"
                      >
                        <UIcon
                          :name="nodeIcon(l)"
                          class="size-4"
                        />
                      </span>
                      <div class="flex-1 min-w-0">
                        <p
                          class="font-bold truncate"
                          :class="isLocked(l) ? 'text-muted' : 'text-highlighted'"
                        >
                          {{ l.title }}
                        </p>
                        <p class="flex flex-wrap items-center gap-x-2 text-xs text-muted">
                          <span>{{ l.itemType === 'QUIZ' ? t('builder.quiz') : l.itemType === 'ASSIGNMENT' ? t('assignment.label') : t('duo.lecture') }}</span>
                          <span v-if="l.itemType === 'QUIZ' && l.quizQuestionCount">{{ t('quiz.questionsCount', { n: l.quizQuestionCount }) }}</span>
                          <span v-else-if="l.itemType === 'ASSIGNMENT' && l.assignmentConfig?.totalPoints">{{ t('assignment.pointsBadge', { n: l.assignmentConfig.totalPoints }) }}</span>
                          <span v-else-if="l.durationMinutes">{{ duration(l.durationMinutes) }}</span>
                          <span v-if="l.drip.locked && c!.access.learn && !c!.access.teaches">{{ lockLabel(l.drip) }}</span>
                        </p>
                      </div>
                      <UIcon
                        :name="isLocked(l) ? 'i-lucide-lock' : 'i-lucide-chevron-right'"
                        class="size-4 shrink-0"
                        :class="isLocked(l) ? 'text-dimmed' : 'text-muted'"
                      />
                    </component>
                  </li>
                </ol>
              </section>
            </div>
          </template>
          <p
            v-else
            class="text-sm text-muted"
          >
            {{ t('courses.noLessons') }}
          </p>
        </section>
      </div>

      <!-- Right Sidebar: Gamified Course HUD (No Enroll Button Inside) -->
      <aside class="lg:sticky lg:top-6 flex flex-col gap-4 order-first lg:order-none">
        <div
          class="rounded-2xl border-2 border-accented bg-default overflow-hidden"
          data-testid="course-cta"
        >
          <img
            v-if="c!.coverUrl"
            :src="c!.coverUrl"
            :alt="c!.title"
            class="hidden lg:block aspect-video w-full object-cover border-b-2 border-default"
          >
          <div class="p-5 flex flex-col gap-4">
            <!-- Teacher / Admin Preview & Builder Controls -->
            <template v-if="c!.access.teaches">
              <div class="flex flex-col gap-1.5">
                <UBadge
                  :label="t('builder.previewMode')"
                  icon="i-lucide-eye"
                  color="info"
                  variant="subtle"
                  size="sm"
                  class="self-start"
                />
                <p class="text-sm text-muted">
                  {{ c!.published ? (c!.visibility === 'PUBLIC' ? t('courses.livepublic') : t('courses.liveprivate')) : t('courses.draftText') }}
                </p>
              </div>
              <div class="flex flex-col gap-2">
                <UButton
                  v-if="firstPreviewLesson"
                  :to="`/courses/${c!.slug}/${firstPreviewLesson.id}`"
                  :label="t('builder.previewCourse')"
                  icon="i-lucide-eye"
                  trailing-icon="i-lucide-arrow-right"
                  block
                  size="lg"
                  class="duo-press font-extrabold"
                  data-testid="preview-course"
                />
                <UButton
                  :to="`/courses/manage/${c!.id}`"
                  :label="t('courses.edit')"
                  icon="i-lucide-pencil"
                  :color="firstPreviewLesson ? 'neutral' : 'primary'"
                  :variant="firstPreviewLesson ? 'outline' : 'solid'"
                  block
                  :size="firstPreviewLesson ? 'md' : 'lg'"
                  class="font-bold"
                />
                <UButton
                  v-if="(c!.speakingCount ?? 0) > 0"
                  :to="`/courses/${c!.slug}/speaking`"
                  :label="t('speakingStudio.title')"
                  icon="i-lucide-mic"
                  color="neutral"
                  variant="ghost"
                  block
                  size="sm"
                />
              </div>
            </template>

            <!-- Enrolled Student Duolingo Progress HUD -->
            <template v-else-if="c!.access.learn">
              <div
                v-if="xp"
                class="grid grid-cols-2 gap-2"
              >
                <div class="rounded-xl border-2 border-flame/30 bg-flame/8 px-3 py-2 flex items-center gap-2">
                  <UIcon
                    name="i-lucide-flame"
                    class="size-5 text-flame shrink-0"
                  />
                  <div>
                    <p class="text-base font-extrabold text-flame leading-none tabular-nums">
                      {{ xp.streak }}
                    </p>
                    <p class="text-[11px] font-bold text-muted mt-0.5">
                      {{ t('duo.streakLabel') }}
                    </p>
                  </div>
                </div>
                <div class="rounded-xl border-2 border-xp/35 bg-xp/10 px-3 py-2 flex items-center gap-2">
                  <UIcon
                    name="i-lucide-zap"
                    class="size-5 text-xp shrink-0"
                  />
                  <div>
                    <p class="text-base font-extrabold text-amber-700 dark:text-xp leading-none tabular-nums">
                      {{ xp.total }}
                    </p>
                    <p class="text-[11px] font-bold text-muted mt-0.5">
                      XP
                    </p>
                  </div>
                </div>
              </div>

              <div>
                <div class="flex items-baseline justify-between gap-2 mb-2">
                  <p class="text-sm font-extrabold text-highlighted">
                    {{ t('courses.progress', { done, of: c!.lessons.length }) }}
                  </p>
                  <span class="text-sm font-extrabold tabular-nums text-correct">{{ progress }}%</span>
                </div>
                <div class="h-3.5 rounded-full bg-accented/80 overflow-hidden">
                  <div
                    class="relative h-full rounded-full bg-correct transition-[width] duration-500 ease-out"
                    :style="{ width: `${Math.max(progress > 0 ? 8 : 0, progress)}%` }"
                  >
                    <span class="absolute inset-x-2 top-1 h-1 rounded-full bg-white/40" />
                  </div>
                </div>
              </div>

              <UButton
                v-if="nextLesson && !nextLesson.drip.locked"
                :to="`/courses/${c!.slug}/${nextLesson.id}`"
                :label="done ? t('courses.continue') : t('courses.start')"
                trailing-icon="i-lucide-arrow-right"
                color="success"
                block
                size="lg"
                class="duo-press font-extrabold"
              />
              <UButton
                v-if="(c!.speakingCount ?? 0) > 0"
                :to="`/courses/${c!.slug}/speaking`"
                :label="t('speakingStudio.title')"
                icon="i-lucide-mic"
                color="neutral"
                variant="outline"
                block
                size="md"
                class="font-bold"
              />
              <UButton
                v-if="c!.visibility === 'PUBLIC'"
                :label="t('courses.leave')"
                color="neutral"
                variant="ghost"
                size="xs"
                class="self-center"
                @click="leave"
              />
            </template>

            <!-- Course Includes Summary (Enroll button lives on the Course Card in /courses) -->
            <USeparator v-if="c!.access.teaches || c!.access.learn" />
            <div>
              <p class="text-sm font-extrabold text-highlighted mb-2.5">
                {{ t('coursePage.includes') }}
              </p>
              <ul class="flex flex-col gap-2 text-sm font-semibold text-toned">
                <li
                  v-for="i in includes"
                  :key="i.icon + i.label"
                  class="flex items-center gap-2.5"
                >
                  <UIcon
                    :name="i.icon"
                    class="size-4 text-primary shrink-0"
                  />{{ i.label }}
                </li>
              </ul>
            </div>
          </div>
        </div>
      </aside>
    </div>

    <!-- Fallback Modal if an unenrolled visitor opens a direct link and clicks a locked node -->
    <UModal
      v-model:open="enrollOpen"
      :title="c!.access.canEnroll || !loggedIn ? t('enrollAsk.title') : t('enrollAsk.privateTitle')"
      data-testid="enroll-modal"
    >
      <template #body>
        <div
          v-if="enrollFor"
          class="flex flex-col gap-4"
        >
          <div class="flex items-center gap-3 rounded-xl bg-elevated/60 p-3">
            <span class="grid place-items-center size-10 rounded-lg bg-default text-toned shrink-0">
              <UIcon
                name="i-lucide-lock"
                class="size-5"
              />
            </span>
            <div class="min-w-0">
              <p class="text-xs text-muted">
                {{ t('courses.lessonOf', { n: enrollFor.position, of: c!.lessons.length }) }}
              </p>
              <p class="font-bold text-highlighted truncate">
                {{ enrollFor.title }}
              </p>
            </div>
          </div>
          <p class="text-sm text-toned">
            {{ c!.access.canEnroll || !loggedIn ? t('enrollAsk.text', { course: c!.title }) : t('enrollAsk.privateText') }}
          </p>
          <div class="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
            <UButton
              :label="t('common.cancel')"
              color="neutral"
              variant="ghost"
              @click="enrollFor = null"
            />
            <UButton
              v-if="loggedIn && c!.access.canEnroll"
              :label="t('enrollAsk.enroll')"
              icon="i-lucide-sparkles"
              :loading="busy"
              class="duo-press font-extrabold"
              data-testid="enroll-confirm"
              @click="enroll"
            />
            <UButton
              v-else-if="!loggedIn"
              :to="`/login?next=${encodeURIComponent(`/courses/${c!.slug}?enroll=${enrollFor.id}`)}`"
              :label="t('courses.signInToEnroll')"
              icon="i-lucide-log-in"
              class="duo-press font-extrabold"
            />
          </div>
        </div>
      </template>
    </UModal>
  </AppPage>
</template>
