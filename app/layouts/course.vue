<script setup lang="ts">
import type { CourseItemType, DripState } from '#shared/utils/lms'

/**
 * Learning a course: the course's own sidebar instead of the app's. At the top the way back to the
 * course's page, the course's title and how far I am; then its topics with their curriculum items
 * (Lesson | Quiz | Assignment), each one a link: done, open now, open, or locked. On a phone the
 * sidebar slides in from the menu button. Teachers & admins see a Preview badge and a direct
 * link back to the Course Builder.
 */
provide(PANEL_LAYOUT, 'course')
interface OutlineLesson {
  id: string
  position: number
  itemType?: CourseItemType
  title: string
  durationMinutes: number | null
  quizQuestionCount?: number
  done: boolean
  drip: DripState
  has: { video: boolean, audio?: boolean, exercises: boolean, live: boolean }
}
interface Outline {
  id: string
  slug: string
  title: string
  speakingCount?: number
  access: { teaches: boolean, learn: boolean }
  modules: { id: string, title: string, lessons: OutlineLesson[] }[]
  lessons: OutlineLesson[]
}

const { t } = useI18n()
const route = useRoute()
const { me } = useMe()
const { xp } = useXp()
const slug = String(route.params.slug)
const { data: c } = await useFetch<Outline>(`/api/courses/${slug}`, { key: `course-outline-${slug}` })

const current = computed(() => String(route.params.lesson ?? ''))
const done = computed(() => c.value?.lessons.filter(l => l.done).length ?? 0)
const total = computed(() => c.value?.lessons.length ?? 0)
const pct = computed(() => (total.value ? Math.round(done.value / total.value * 100) : 0))

// Topics fold; the one holding the open lesson stays open.
const open = ref(new Set<string>())
watch([current, c], () => {
  const m = c.value?.modules.find(x => x.lessons.some(l => l.id === current.value))
  if (m) open.value = new Set([...open.value, m.id])
}, { immediate: true })
function toggle(id: string) {
  const next = new Set(open.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  open.value = next
}
const topicName = (m: { id: string, title: string }, i: number) => (m.id === '__ungrouped__' ? t(c.value!.modules.length > 1 ? 'builder.outsideTopicsTitle' : 'courses.lessonsTitle') : m.title || t('builder.topicN', { n: i + 1 }))
const lockedFor = (l: OutlineLesson) => l.drip?.locked && !c.value?.access.teaches
function icon(l: OutlineLesson) {
  if (l.done) return 'i-lucide-check'
  if (lockedFor(l)) return 'i-lucide-lock'
  if (l.itemType === 'QUIZ') return 'i-lucide-sparkles'
  if (l.itemType === 'ASSIGNMENT') return 'i-lucide-clipboard-pen'
  if (l.has.video) return 'i-lucide-play'
  if (l.has.audio) return 'i-lucide-audio-lines'
  return 'i-lucide-book-open'
}
function nodeBadgeClass(l: OutlineLesson) {
  if (l.id === current.value) return 'bg-primary text-white ring-4 ring-primary/20'
  if (l.done) return 'bg-correct text-white'
  if (lockedFor(l)) return 'bg-elevated text-dimmed'
  if (l.itemType === 'QUIZ') return 'bg-primary/15 text-primary'
  if (l.itemType === 'ASSIGNMENT') return 'bg-xp/20 text-amber-700 dark:text-xp'
  return 'bg-elevated text-toned'
}
const minutes = (n: number | null) => (n ? (n >= 60 ? t('builder.hoursMinutes', { h: Math.floor(n / 60), m: n % 60 }) : t('builder.minutes', { n })) : '')
function itemSubtitle(l: OutlineLesson) {
  if (l.itemType === 'QUIZ') {
    return [t('builder.quiz'), l.quizQuestionCount ? t('quiz.questionsCount', { n: l.quizQuestionCount }) : ''].filter(Boolean).join(' · ')
  }
  if (l.itemType === 'ASSIGNMENT') return t('assignment.label')
  return [t('duo.lecture'), minutes(l.durationMinutes)].filter(Boolean).join(' · ')
}
</script>

<template>
  <UDashboardGroup
    unit="rem"
    storage="local"
  >
    <UDashboardSidebar
      id="course"
      collapsible
      resizable
      :default-size="21"
      :min-size="15"
      :max-size="28"
      :ui="{ footer: 'border-t border-default flex-col items-stretch gap-1', body: 'gap-0 px-2' }"
    >
      <template #header="{ collapsed }">
        <UButton
          :to="`/courses/${slug}`"
          icon="i-lucide-arrow-left"
          :label="collapsed ? undefined : t('lessonNav.back')"
          :square="collapsed"
          color="neutral"
          variant="ghost"
          class="-ms-1 font-bold"
          data-testid="course-back"
        />
      </template>

      <template #default="{ collapsed }">
        <template v-if="c && !collapsed">
          <div class="px-2 pt-1 pb-4 border-b border-default flex flex-col gap-2.5">
            <UBadge
              v-if="c.access.teaches"
              :label="t('builder.previewMode')"
              icon="i-lucide-eye"
              color="info"
              variant="subtle"
              size="xs"
              class="self-start"
            />
            <NuxtLink
              :to="`/courses/${slug}`"
              class="block font-extrabold text-highlighted leading-snug line-clamp-2 hover:text-primary"
            >
              {{ c.title }}
            </NuxtLink>

            <!-- Duolingo Streak & XP Mini HUD -->
            <div
              v-if="xp"
              class="flex items-center gap-2"
            >
              <span class="inline-flex items-center gap-1 rounded-xl bg-flame/12 px-2.5 py-1 text-xs font-extrabold text-flame tabular-nums">
                <UIcon
                  name="i-lucide-flame"
                  class="size-3.5"
                />
                {{ xp.streak }}
              </span>
              <span class="inline-flex items-center gap-1 rounded-xl bg-xp/15 px-2.5 py-1 text-xs font-extrabold text-amber-700 dark:text-xp tabular-nums">
                <UIcon
                  name="i-lucide-zap"
                  class="size-3.5 text-xp"
                />
                {{ xp.total }} XP
              </span>
            </div>

            <!-- Glossy Duolingo Progress Bar -->
            <div>
              <div class="flex items-baseline justify-between text-xs font-bold text-muted tabular-nums mb-1.5">
                <span>{{ t('courses.progress', { done, of: total }) }}</span>
                <span class="text-correct font-extrabold">{{ pct }}%</span>
              </div>
              <div class="h-3 rounded-full bg-accented/80 overflow-hidden">
                <div
                  class="relative h-full rounded-full bg-correct transition-[width] duration-500 ease-out"
                  :style="{ width: `${Math.max(pct > 0 ? 8 : 0, pct)}%` }"
                >
                  <span class="absolute inset-x-1.5 top-0.5 h-0.5 rounded-full bg-white/40" />
                </div>
              </div>
            </div>
          </div>

          <nav
            class="py-2 flex flex-col gap-1"
            :aria-label="t('coursePage.curriculum')"
            data-testid="course-outline"
          >
            <section
              v-for="(m, mi) in c.modules"
              :key="m.id"
            >
              <button
                type="button"
                class="w-full flex items-start gap-2 rounded-xl px-2 py-2 text-start hover:bg-elevated/60 cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
                :aria-expanded="open.has(m.id)"
                @click="toggle(m.id)"
              >
                <UIcon
                  name="i-lucide-chevron-right"
                  class="size-4 mt-0.5 text-muted shrink-0 transition-transform duration-200"
                  :class="open.has(m.id) ? 'rotate-90' : ''"
                />
                <span class="min-w-0 flex-1">
                  <span class="block text-sm font-extrabold text-highlighted leading-snug">{{ topicName(m, mi) }}</span>
                  <span class="block text-xs font-bold text-muted tabular-nums">{{ m.lessons.filter(l => l.done).length }}/{{ m.lessons.length }}</span>
                </span>
              </button>
              <ol
                v-show="open.has(m.id)"
                class="relative ms-4 ps-3 pb-2 flex flex-col gap-1 before:content-[''] before:absolute before:left-[1.15rem] before:top-2 before:bottom-4 before:w-0.5 before:bg-accented"
              >
                <li
                  v-for="l in m.lessons"
                  :key="l.id"
                  class="relative"
                >
                  <NuxtLink
                    :to="`/courses/${slug}/${l.id}`"
                    class="flex items-start gap-2.5 rounded-xl px-2 py-1.5 text-sm transition-colors"
                    :class="l.id === current ? 'bg-primary/10 text-primary' : lockedFor(l) ? 'text-dimmed hover:bg-elevated/50' : 'text-toned hover:bg-elevated/60 hover:text-highlighted'"
                    :aria-current="l.id === current ? 'page' : undefined"
                    data-testid="outline-lesson"
                  >
                    <span
                      class="relative z-10 size-7 mt-0.5 shrink-0 rounded-full grid place-items-center transition-all"
                      :class="nodeBadgeClass(l)"
                    >
                      <UIcon
                        :name="icon(l)"
                        class="size-3.5"
                      />
                    </span>
                    <span class="min-w-0 flex-1">
                      <span
                        class="block leading-snug line-clamp-2"
                        :class="l.id === current ? 'font-extrabold' : 'font-bold'"
                      >{{ l.title }}</span>
                      <span
                        v-if="itemSubtitle(l)"
                        class="block text-[11px] font-semibold text-muted"
                      >{{ itemSubtitle(l) }}</span>
                    </span>
                  </NuxtLink>
                </li>
              </ol>
            </section>
          </nav>
        </template>
      </template>

      <template #footer="{ collapsed }">
        <UButton
          v-if="c?.access.teaches"
          :to="`/courses/manage/${c.id}`"
          icon="i-lucide-wrench"
          :label="collapsed ? undefined : t('builder.courseBuilder')"
          :square="collapsed"
          color="primary"
          variant="soft"
          block
          class="justify-start font-bold"
        />
        <UButton
          :to="homeOf(me?.role)"
          icon="i-lucide-layout-dashboard"
          :label="collapsed ? undefined : t('nav.dashboard')"
          :square="collapsed"
          color="neutral"
          variant="ghost"
          block
          class="justify-start font-bold"
        />
      </template>
    </UDashboardSidebar>

    <slot />
  </UDashboardGroup>
</template>
