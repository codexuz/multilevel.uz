<script setup lang="ts">
import type { LiveLesson } from '~/components/online/Row.vue'

interface RecentTest {
  id: string
  skill: string
  exam?: string
  partNumber: number | null
  status: string
  test: { slug: string, title: string } | null
  submittedAt: string
  correct: number | null
  total: number | null
  score: number | null
  band?: number | null
  cefrLevel: string | null
  held?: boolean
}

interface DashboardPayload {
  summary: {
    testsDone: number
    coursesCount: number
    lessonsCompleted: number
    totalCourseLessons: number
    exercisesPassed: number
    avgExerciseScore: number | null
    wordsDue: number
    pendingAssignments: number
  }
  skills: Array<{ skill: string, exam: string, value: number | null, pct: number, attempts: number }>
  recentTests: RecentTest[]
  groups: Array<{ id: string, name: string, exam: string, level: string | null }>
  assignments: Array<{
    id: string
    group: string
    exam: string
    skill: string | null
    partNumber: number | null
    note: string | null
    dueAt: string | null
    test: { slug: string, title: string } | null
    to: string | null
    mine: { attemptId: string, score: number | null, band: number | null, status: string, at: string } | null
  }>
  upcomingClasses: LiveLesson[]
  courses: Array<{
    id: string
    slug: string
    title: string
    exam: string | null
    level: string | null
    dripMode: DripMode
    modules: number
    lessons: number
    done: number
    progressPct: number
    exercisesTotal: number
    exercisesPassed: number
    nextLessonId: string | null
  }>
}

const { me } = useMe()
const { t } = useI18n()
useSeoMeta({ title: () => t('nav.dashboard'), robots: 'noindex' })
const { data, status } = await useFetch<DashboardPayload>('/api/me/dashboard')
const { xp } = useXp()

const firstName = computed(() => me.value?.name?.split(' ')[0] || '')
const hasGroups = computed(() => (data.value?.groups?.length ?? 0) > 0)
const { data: myGroups } = await useMyGroups()

/** The day: the exam ahead, today's speaking, mistakes and this week's board (one call beside the page's). */
interface Today {
  exam: { exam: 'IELTS' | 'MULTILEVEL', daysLeft: number | null, target: number } | null
  section: { next: { skill: string, score: number | null, target: number | null, to: string } | null, done: number, of: number } | null
  talk: { used: number, left: number, limit: number, topic: string } | null
  mistakes: number | null
  board: { xp: number, rank: number | null, players: number, top: { name: string, avatarUrl: string | null, xp: number, me: boolean }[] } | null
}
const { data: today } = useLazyFetch<Today>('/api/me/today', { server: false })

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`
const examName = (e: string) => (e === 'IELTS' ? 'IELTS' : 'Multilevel')
const scoreText = (v: number, exam: string) => (exam === 'IELTS' ? t('tp.band', { band: fmtBand(v) }) : `${v}/75`)

/** The line under the greeting: the exam and the target, or a nudge to set them. */
const examLine = computed(() => {
  const e = today.value?.exam
  if (!e || e.daysLeft == null || e.daysLeft < 0) return null
  const name = examName(e.exam)
  const when = e.daysLeft === 0 ? t('sdash.examToday', { exam: name }) : t('sdash.examIn', { exam: name, n: e.daysLeft }, e.daysLeft)
  return `${when} · ${t('sdash.aiming', { target: scoreText(e.target, e.exam) })}`
})

interface Task { key: string, icon: string, tone: string, title: string, detail: string, to: string, done: boolean, progress?: number }
/** Today's list: what is left first, what is done after it. Only what applies to this learner. */
const tasks = computed<Task[]>(() => {
  const d = data.value
  const list: Task[] = []
  if (xp.value) {
    const met = xp.value.today >= xp.value.goal
    list.push({
      key: 'xp', icon: 'i-lucide-zap', tone: 'text-xp bg-xp/12',
      title: met ? t('sdash.task.xpDone', { n: xp.value.today }) : t('sdash.task.xp', { n: xp.value.goal }),
      detail: met ? t('xp.goalMet') : t('sdash.task.xpLeft', { n: xp.value.goal - xp.value.today }),
      to: '/tests', done: met, progress: Math.min(100, Math.round(xp.value.today / Math.max(1, xp.value.goal) * 100))
    })
  }
  if (d && hasGroups.value) {
    const next = d.assignments.filter(a => !a.mine).sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'))[0]
    list.push(next
      ? {
          key: 'homework', icon: 'i-lucide-calendar-check', tone: 'text-warning bg-warning/12',
          title: t('sdash.task.homework'),
          detail: [next.test?.title || (next.skill ? skillLabel(next.skill) : next.note), next.group, next.dueAt ? t('sdash.task.due', { date: localeDate(next.dueAt, intlLocale(), { day: 'numeric', month: 'short' }) }) : null].filter(Boolean).join(' · '),
          to: next.to || '/groups', done: false
        }
      : { key: 'homework', icon: 'i-lucide-calendar-check', tone: 'text-warning bg-warning/12', title: t('sdash.task.homeworkDone'), detail: t('sdash.task.homeworkDoneText'), to: '/groups', done: true })
  }
  if (d && d.summary.wordsDue > 0) {
    list.push({ key: 'words', icon: 'i-lucide-book-open-text', tone: 'text-primary bg-primary/12', title: t('sdash.task.words', { n: d.summary.wordsDue }, d.summary.wordsDue), detail: t('sdash.task.wordsText'), to: '/words/review', done: false })
  }
  const talk = today.value?.talk
  if (talk) {
    const done = talk.used >= 60
    list.push({
      key: 'talk', icon: 'i-lucide-audio-lines', tone: 'text-info bg-info/12', title: t('sdash.task.talk'),
      detail: done ? t('sdash.task.talkDone', { time: clock(talk.used) }) : t('sdash.task.talkText', { time: clock(talk.left), topic: talk.topic }),
      to: '/tutor/talk', done
    })
  }
  const sec = today.value?.section
  if (sec) {
    const n = sec.next
    list.push(n
      ? {
          key: 'section', icon: 'i-lucide-clipboard-list', tone: 'text-primary bg-primary/12',
          title: t('sdash.task.section', { skill: skillLabel(n.skill) }),
          detail: `${n.score != null && n.target != null && today.value?.exam ? t('sdash.task.sectionNow', { score: scoreText(n.score, today.value.exam.exam), target: scoreText(n.target, today.value.exam.exam) }) : t('sdash.task.sectionNew')} · ${t('sdash.task.sectionText', { done: sec.done, of: sec.of })}`,
          to: n.to, done: false
        }
      : { key: 'section', icon: 'i-lucide-clipboard-list', tone: 'text-primary bg-primary/12', title: t('sdash.task.sectionDone'), detail: t('sdash.task.sectionText', { done: sec.done, of: sec.of }), to: '/results', done: true })
  }
  const wrong = today.value?.mistakes
  if (wrong) {
    list.push({ key: 'mistakes', icon: 'i-lucide-notebook-pen', tone: 'text-error bg-error/12', title: t('sdash.task.mistakes', { n: wrong }, wrong), detail: t('sdash.task.mistakesText'), to: '/mistakes', done: false })
  }
  return [...list.filter(x => !x.done), ...list.filter(x => x.done)]
})
const doneCount = computed(() => tasks.value.filter(x => x.done).length)

/** Where each skill stands against the target, as a share of the scale. */
const targetPct = computed(() => {
  const e = today.value?.exam
  return e ? Math.min(100, Math.round(e.target / (e.exam === 'IELTS' ? 9 : 75) * 100)) : null
})

const tools = computed(() => [
  { to: '/tutor', icon: 'i-lucide-sparkles', label: t('tutor.nav') },
  { to: '/tutor/talk', icon: 'i-lucide-audio-lines', label: t('talk.nav') },
  { to: '/mistakes', icon: 'i-lucide-notebook-pen', label: t('mistakes.nav') },
  { to: '/predictions', icon: 'i-lucide-crown', label: t('predictions.nav') },
  { to: '/calculator', icon: 'i-lucide-calculator', label: t('calc.title') },
  { to: '/words', icon: 'i-lucide-book-open-text', label: t('nav.words') }
])
</script>

<template>
  <AppPage
    :title="t('nav.dashboard')"
    icon="i-lucide-layout-dashboard"
  >
    <template #actions>
      <UButton
        to="/tests"
        :label="t('sdash.takeTest')"
        icon="i-lucide-clipboard-list"
        size="sm"
      />
      <UButton
        to="/courses"
        :label="t('nav.courses')"
        icon="i-lucide-graduation-cap"
        size="sm"
        color="neutral"
        variant="outline"
      />
    </template>

    <div class="flex flex-col gap-5 w-full">
      <!-- Greeting Header -->
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 class="text-2xl sm:text-3xl font-bold text-highlighted">
            {{ firstName ? t('sdash.welcome', { name: firstName }) : t('nav.dashboard') }}
          </h1>
          <p
            class="text-sm text-muted mt-1"
            data-testid="dash-exam"
          >
            <template v-if="examLine">
              {{ examLine }}
            </template>
            <template v-else>
              {{ t('sdash.lead') }}
            </template>
          </p>
        </div>
        <div
          v-if="hasGroups"
          class="flex flex-wrap items-center gap-1.5"
        >
          <UButton
            v-for="g in data!.groups"
            :key="g.id"
            :to="`/groups/${g.id}`"
            :label="`${g.name} · ${g.exam === 'IELTS' ? 'IELTS' : 'Multilevel'}`"
            icon="i-lucide-users"
            color="primary"
            variant="soft"
            size="xs"
          />
        </div>
      </div>

      <StoryTray />

      <!-- Loading Skeleton -->
      <div
        v-if="status === 'pending' && !data"
        class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3"
      >
        <USkeleton
          v-for="i in 4"
          :key="i"
          class="h-24 rounded-xl"
        />
      </div>

      <template v-else-if="data">
        <div class="grid lg:grid-cols-[minmax(0,1fr)_22rem] gap-5 items-start">
          <div class="flex flex-col gap-5 min-w-0">
            <!-- Today: what to do, what is left first -->
            <UCard
              :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-3' }"
              data-testid="dash-today"
            >
              <div class="flex items-center justify-between gap-3">
                <h2 class="text-lg font-extrabold text-highlighted">
                  {{ t('sdash.today') }}
                </h2>
                <p
                  v-if="tasks.length"
                  class="text-sm font-bold tabular-nums"
                  :class="doneCount === tasks.length ? 'text-success' : 'text-muted'"
                >
                  {{ doneCount === tasks.length ? t('sdash.todayAll') : t('sdash.todayCount', { done: doneCount, all: tasks.length }) }}
                </p>
              </div>
              <div
                v-if="tasks.length"
                class="grid gap-1"
                :style="{ gridTemplateColumns: `repeat(${tasks.length}, minmax(0, 1fr))` }"
                aria-hidden="true"
              >
                <span
                  v-for="x in tasks"
                  :key="x.key"
                  class="h-1.5 rounded-full"
                  :class="x.done ? 'bg-success' : 'bg-accented'"
                />
              </div>
              <ul class="-mx-2 flex flex-col gap-0.5">
                <li
                  v-for="x in tasks"
                  :key="x.key"
                >
                  <NuxtLink
                    :to="x.to"
                    class="group flex items-center gap-3.5 rounded-xl px-2 py-2.5 hover:bg-elevated/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    :data-testid="`dash-task-${x.key}`"
                  >
                    <span
                      class="grid place-items-center size-10 rounded-xl shrink-0"
                      :class="x.done ? 'bg-success/12 text-success' : x.tone"
                    >
                      <UIcon
                        :name="x.done ? 'i-lucide-check' : x.icon"
                        class="size-5"
                      />
                    </span>
                    <span class="min-w-0 flex-1">
                      <span
                        class="block font-bold leading-snug"
                        :class="x.done ? 'text-muted' : 'text-highlighted'"
                      >{{ x.title }}</span>
                      <span class="block text-sm text-muted truncate">{{ x.detail }}</span>
                      <span
                        v-if="x.progress != null && !x.done"
                        class="mt-2 block h-1.5 max-w-60 rounded-full bg-accented overflow-hidden"
                      >
                        <span
                          class="block h-full rounded-full bg-xp"
                          :style="{ width: `${x.progress}%` }"
                        />
                      </span>
                    </span>
                    <UIcon
                      v-if="!x.done"
                      name="i-lucide-chevron-right"
                      class="size-5 text-dimmed group-hover:text-highlighted transition-colors shrink-0"
                    />
                  </NuxtLink>
                </li>
              </ul>
            </UCard>

            <!-- Scores: each skill against the target -->
            <UCard :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-4' }">
              <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                <h2 class="text-lg font-extrabold text-highlighted">
                  {{ t('sdash.skills') }}
                </h2>
                <div class="flex flex-wrap items-center gap-2">
                  <UBadge
                    v-if="today?.exam"
                    :label="t('sdash.target', { target: scoreText(today.exam.target, today.exam.exam) })"
                    color="neutral"
                    variant="soft"
                    icon="i-lucide-target"
                  />
                  <UButton
                    to="/results"
                    :label="t('sdash.allResults')"
                    trailing-icon="i-lucide-arrow-right"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                  />
                </div>
              </div>
              <div class="grid sm:grid-cols-2 gap-x-6 gap-y-4">
                <NuxtLink
                  v-for="s in data.skills"
                  :key="s.skill"
                  to="/results"
                  class="flex items-center gap-3 rounded-lg -m-1.5 p-1.5 hover:bg-elevated/50 transition-colors"
                  :data-testid="`dash-skill-${s.skill}`"
                >
                  <img
                    :src="SKILL_ART[s.skill]"
                    alt=""
                    class="size-9 shrink-0"
                  >
                  <span class="min-w-0 flex-1">
                    <span class="flex items-baseline justify-between gap-2">
                      <span class="text-sm font-bold text-highlighted">{{ skillLabel(s.skill) }}</span>
                      <span
                        class="text-sm tabular-nums"
                        :class="s.value != null ? 'font-extrabold text-highlighted' : 'text-muted'"
                      >
                        {{ s.value != null ? scoreText(s.value, s.exam) : t('sdash.notYet') }}
                      </span>
                    </span>
                    <span class="relative mt-1.5 block h-2 rounded-full bg-accented">
                      <span
                        class="absolute inset-y-0 left-0 rounded-full"
                        :class="targetPct != null && s.pct >= targetPct && today?.exam?.exam === s.exam ? 'bg-success' : 'bg-primary'"
                        :style="{ width: `${s.pct}%` }"
                      />
                      <span
                        v-if="targetPct != null && (s.value == null || today?.exam?.exam === s.exam)"
                        class="absolute -top-1 -bottom-1 w-0.5 rounded-full bg-inverted/60"
                        :style="{ left: `calc(${targetPct}% - 1px)` }"
                      />
                    </span>
                  </span>
                </NuxtLink>
              </div>
            </UCard>
          </div>

          <aside class="flex flex-col gap-5 min-w-0">
            <UCard
              v-if="xp"
              :ui="{ body: 'p-4 sm:p-5' }"
            >
              <XpGoalCard
                :xp="xp"
                compact
              />
            </UCard>

            <!-- This week's board: my place and the top three -->
            <UCard
              v-if="today?.board"
              :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-3' }"
              data-testid="dash-board"
            >
              <div class="flex items-center justify-between gap-2">
                <h2 class="font-extrabold text-highlighted flex items-center gap-2">
                  <UIcon
                    name="i-lucide-trophy"
                    class="size-5 text-xp"
                  />
                  {{ t('sdash.boardWeek') }}
                </h2>
                <UButton
                  to="/leaderboard"
                  :label="t('sdash.boardOpen')"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  trailing-icon="i-lucide-arrow-right"
                />
              </div>
              <p class="text-sm">
                <span
                  v-if="today.board.rank"
                  class="font-extrabold text-highlighted tabular-nums"
                >{{ t('board.yourPlace', { rank: today.board.rank, players: today.board.players }) }} · {{ today.board.xp }} XP</span>
                <span
                  v-else
                  class="text-muted"
                >{{ t('sdash.boardNone') }}</span>
              </p>
              <ol
                v-if="today.board.top.length"
                class="flex flex-col gap-1"
              >
                <li
                  v-for="(r, i) in today.board.top"
                  :key="i"
                  class="flex items-center gap-2.5 rounded-lg px-2 py-1.5"
                  :class="r.me ? 'bg-primary/10' : ''"
                >
                  <span class="w-4 text-center text-sm font-extrabold tabular-nums text-muted">{{ i + 1 }}</span>
                  <UAvatar
                    :src="r.avatarUrl || undefined"
                    :alt="r.name || t('board.student')"
                    size="xs"
                  />
                  <span class="min-w-0 flex-1 truncate text-sm font-semibold text-highlighted">{{ r.me ? t('board.you') : r.name || t('board.student') }}</span>
                  <span class="text-sm font-bold tabular-nums text-toned">{{ r.xp }} XP</span>
                </li>
              </ol>
            </UCard>

            <!-- Tools: one list, not tiles -->
            <UCard :ui="{ body: 'p-2' }">
              <h2 class="px-2.5 pt-2 pb-1 text-sm font-bold text-muted">
                {{ t('sdash.tools') }}
              </h2>
              <nav class="grid grid-cols-2 gap-0.5">
                <NuxtLink
                  v-for="x in tools"
                  :key="x.to"
                  :to="x.to"
                  class="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-semibold text-toned hover:bg-elevated hover:text-highlighted transition-colors"
                >
                  <UIcon
                    :name="x.icon"
                    class="size-4.5 text-primary shrink-0"
                  />
                  <span class="truncate">{{ x.label }}</span>
                </NuxtLink>
              </nav>
            </UCard>
          </aside>
        </div>

        <AdSlot placement="dashboard" />

        <!-- My groups & online classes (only for a student in a group) -->
        <div
          v-if="hasGroups"
          class="grid lg:grid-cols-3 gap-5"
        >
          <!-- My groups: what is waiting in each (the work itself is on each group's page) -->
          <UCard
            :class="data.upcomingClasses.length ? 'lg:col-span-2' : 'lg:col-span-3'"
            :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-3' }"
            data-testid="dash-groups"
          >
            <div class="flex items-center justify-between gap-2">
              <h2 class="font-semibold text-highlighted flex items-center gap-2">
                <UIcon
                  name="i-lucide-users"
                  class="size-4 text-primary"
                />
                {{ t('groups.title') }}
              </h2>
              <UButton
                to="/groups"
                :label="t('tdash.all')"
                size="xs"
                color="neutral"
                variant="ghost"
              />
            </div>
            <div class="grid sm:grid-cols-2 gap-3">
              <GroupCard
                v-for="g in myGroups.groups"
                :key="g.id"
                :group="g"
                compact
              />
            </div>
          </UCard>

          <UCard
            v-if="data.upcomingClasses.length"
            :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-3' }"
          >
            <div class="flex items-center justify-between gap-2">
              <h2 class="font-semibold text-highlighted flex items-center gap-2">
                <UIcon
                  name="i-lucide-video"
                  class="size-4 text-primary"
                />
                {{ t('nav.online') }}
              </h2>
              <UButton
                to="/online"
                :label="t('tdash.all')"
                size="xs"
                color="neutral"
                variant="ghost"
              />
            </div>
            <div class="divide-y divide-default rounded-xl ring ring-default overflow-hidden">
              <OnlineRow
                v-for="l in data.upcomingClasses.slice(0, 3)"
                :key="l.id"
                :lesson="l"
              />
            </div>
          </UCard>
        </div>

        <!-- Bottom 2-Column Grid: Course Progress + Tests Last Done -->
        <div class="grid lg:grid-cols-2 gap-5">
          <!-- LMS Course Progress -->
          <UCard :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-4' }">
            <div class="flex items-center justify-between gap-2">
              <h2 class="font-semibold text-highlighted flex items-center gap-2">
                <UIcon
                  name="i-lucide-graduation-cap"
                  class="size-4 text-primary"
                />
                {{ t('sdash.courseProgress') }}
              </h2>
              <UButton
                to="/courses"
                :label="t('courses.browse')"
                trailing-icon="i-lucide-arrow-right"
                size="xs"
                color="neutral"
                variant="ghost"
              />
            </div>

            <div
              v-if="data.courses.length"
              class="flex flex-col gap-3"
            >
              <div
                v-for="c in data.courses"
                :key="c.id"
                class="group relative rounded-xl ring ring-default p-3.5 flex flex-col gap-2.5 hover:ring-primary/50 hover:bg-elevated/30 transition-colors"
                data-testid="dash-course"
              >
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <!-- The whole card opens the course (the link stretches over it); Continue opens the next lesson. -->
                    <NuxtLink
                      :to="`/courses/${c.slug}`"
                      class="font-semibold text-sm text-highlighted group-hover:text-primary line-clamp-1 after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-primary"
                    >
                      {{ c.title }}
                    </NuxtLink>
                    <p class="text-xs text-muted mt-0.5">
                      {{ t('courses.learnerDone', { done: c.done, of: c.lessons }) }}
                      <span v-if="c.exercisesTotal"> · {{ t('sdash.quizzesDone', { done: c.exercisesPassed, of: c.exercisesTotal }) }}</span>
                    </p>
                  </div>
                  <UButton
                    :to="c.nextLessonId ? `/courses/${c.slug}/${c.nextLessonId}` : `/courses/${c.slug}`"
                    :label="c.done > 0 ? t('courses.continue') : t('courses.taskStart')"
                    size="xs"
                    variant="soft"
                    trailing-icon="i-lucide-arrow-right"
                    class="relative z-10 shrink-0"
                  />
                </div>
                <div class="flex items-center gap-2">
                  <UProgress
                    :model-value="c.progressPct"
                    size="xs"
                    class="flex-1"
                  />
                  <span class="text-xs font-semibold text-highlighted tabular-nums">{{ c.progressPct }}%</span>
                </div>
              </div>
            </div>
            <UEmpty
              v-else
              icon="i-lucide-graduation-cap"
              :title="t('sdash.noCourses')"
              :description="t('sdash.noCoursesText')"
              :actions="[{ label: t('courses.browse'), to: '/courses' }]"
              variant="naked"
            />
          </UCard>

          <!-- Tests Last Done -->
          <UCard :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-4' }">
            <div class="flex items-center justify-between gap-2">
              <h2 class="font-semibold text-highlighted flex items-center gap-2">
                <UIcon
                  name="i-lucide-history"
                  class="size-4 text-primary"
                />
                {{ t('sdash.lastTests') }}
              </h2>
              <UButton
                to="/results"
                :label="t('sdash.allResults')"
                trailing-icon="i-lucide-arrow-right"
                size="xs"
                color="neutral"
                variant="ghost"
              />
            </div>

            <div
              v-if="data.recentTests.length"
              class="rounded-xl ring ring-default divide-y divide-default overflow-hidden"
            >
              <NuxtLink
                v-for="r in data.recentTests"
                :key="r.id"
                :to="`/results/${r.id}`"
                class="flex items-center gap-3 px-3.5 py-2.5 hover:bg-elevated/50 transition-colors"
              >
                <div class="size-9 shrink-0 rounded-lg bg-elevated grid place-items-center">
                  <img
                    :src="SKILL_ART[r.skill]"
                    alt=""
                    class="size-6"
                  >
                </div>
                <div class="min-w-0 flex-1">
                  <p class="text-sm font-medium text-highlighted truncate">
                    {{ r.test?.title || t('sdash.test') }}
                  </p>
                  <p class="text-xs text-muted truncate">
                    {{ r.exam === 'IELTS' ? 'IELTS · ' : '' }}{{ skillLabel(r.skill) }}{{ r.partNumber ? ` ${partName(r.skill, r.partNumber, r.exam)}` : '' }} · {{ relativeTime(r.submittedAt) }}
                  </p>
                </div>
                <div
                  v-if="hasResult(r)"
                  class="text-right shrink-0"
                >
                  <p class="text-sm font-bold text-highlighted tabular-nums leading-none">
                    {{ fmtResult(r) }}<span class="text-[11px] font-normal text-muted">{{ r.band != null ? '' : '/75' }}</span>
                  </p>
                  <UBadge
                    v-if="resultLevel(r)"
                    :label="resultLevel(r) === 'A2' ? t('common.belowB1') : resultLevel(r)!"
                    :color="resultColor(r)"
                    variant="soft"
                    size="xs"
                    class="mt-1"
                  />
                </div>
                <UBadge
                  v-else
                  :label="r.held ? t('sdash.held') : t('sdash.marking')"
                  color="neutral"
                  variant="subtle"
                  size="xs"
                />
              </NuxtLink>
            </div>
            <UEmpty
              v-else
              icon="i-lucide-clipboard-list"
              :title="t('sdash.noTests')"
              :description="t('sdash.noTestsText')"
              :actions="[{ label: t('sdash.takeTest'), to: '/tests' }]"
              variant="naked"
            />
          </UCard>
        </div>
      </template>
    </div>
  </AppPage>
</template>
