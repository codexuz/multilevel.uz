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
  if (l.done) return 'i-lucide-circle-check'
  if (lockedFor(l)) return 'i-lucide-lock'
  if (l.itemType === 'QUIZ') return 'i-lucide-list-checks'
  if (l.itemType === 'ASSIGNMENT') return 'i-lucide-clipboard-pen'
  if (l.id === current.value) return 'i-lucide-circle-dot'
  if (l.has.video) return 'i-lucide-circle-play'
  if (l.has.audio) return 'i-lucide-audio-lines'
  return 'i-lucide-circle'
}
const minutes = (n: number | null) => (n ? (n >= 60 ? t('builder.hoursMinutes', { h: Math.floor(n / 60), m: n % 60 }) : t('builder.minutes', { n })) : '')
function itemSubtitle(l: OutlineLesson) {
  if (l.itemType === 'QUIZ') {
    return [t('builder.quiz'), l.quizQuestionCount ? t('quiz.questionsCount', { n: l.quizQuestionCount }) : ''].filter(Boolean).join(' · ')
  }
  if (l.itemType === 'ASSIGNMENT') return t('assignment.label')
  return [minutes(l.durationMinutes), l.has.exercises ? t('builder.quiz') : ''].filter(Boolean).join(' · ')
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
      :default-size="20"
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
          class="-ms-1"
          data-testid="course-back"
        />
      </template>

      <template #default="{ collapsed }">
        <template v-if="c && !collapsed">
          <div class="px-2 pt-1 pb-4 border-b border-default">
            <UBadge
              v-if="c.access.teaches"
              :label="t('builder.previewMode')"
              icon="i-lucide-eye"
              color="info"
              variant="subtle"
              size="xs"
              class="mb-2"
            />
            <NuxtLink
              :to="`/courses/${slug}`"
              class="block font-semibold text-highlighted leading-snug line-clamp-2 hover:text-primary"
            >
              {{ c.title }}
            </NuxtLink>
            <div class="mt-3 flex items-baseline justify-between text-xs text-muted tabular-nums">
              <span>{{ t('courses.progress', { done, of: total }) }}</span>
              <span>{{ pct }}%</span>
            </div>
            <UProgress
              :model-value="pct"
              size="xs"
              class="mt-1.5"
            />
          </div>

          <nav
            class="py-2 flex flex-col"
            :aria-label="t('coursePage.curriculum')"
            data-testid="course-outline"
          >
            <section
              v-for="(m, mi) in c.modules"
              :key="m.id"
            >
              <button
                type="button"
                class="w-full flex items-start gap-2 rounded-lg px-2 py-2 text-start hover:bg-elevated/60 cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
                :aria-expanded="open.has(m.id)"
                @click="toggle(m.id)"
              >
                <UIcon
                  name="i-lucide-chevron-right"
                  class="size-4 mt-0.5 text-muted shrink-0 transition-transform duration-200"
                  :class="open.has(m.id) ? 'rotate-90' : ''"
                />
                <span class="min-w-0 flex-1">
                  <span class="block text-sm font-semibold text-highlighted leading-snug">{{ topicName(m, mi) }}</span>
                  <span class="block text-xs text-muted tabular-nums">{{ m.lessons.filter(l => l.done).length }}/{{ m.lessons.length }}</span>
                </span>
              </button>
              <ol
                v-show="open.has(m.id)"
                class="pb-1"
              >
                <li
                  v-for="l in m.lessons"
                  :key="l.id"
                >
                  <NuxtLink
                    :to="`/courses/${slug}/${l.id}`"
                    class="flex items-start gap-2.5 rounded-lg ms-4 px-2 py-1.5 text-sm transition-colors"
                    :class="l.id === current ? 'bg-primary/10 text-primary' : lockedFor(l) ? 'text-dimmed hover:bg-elevated/60' : 'text-toned hover:bg-elevated/60 hover:text-highlighted'"
                    :aria-current="l.id === current ? 'page' : undefined"
                    data-testid="outline-lesson"
                  >
                    <UIcon
                      :name="icon(l)"
                      class="size-4 mt-0.5 shrink-0"
                      :class="l.done ? 'text-success' : l.itemType === 'QUIZ' ? 'text-primary' : l.itemType === 'ASSIGNMENT' ? 'text-warning' : ''"
                    />
                    <span class="min-w-0 flex-1">
                      <span
                        class="block leading-snug line-clamp-2"
                        :class="l.id === current ? 'font-semibold' : ''"
                      >{{ l.title }}</span>
                      <span
                        v-if="itemSubtitle(l)"
                        class="block text-xs text-muted"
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
          class="justify-start"
        />
        <UButton
          :to="homeOf(me?.role)"
          icon="i-lucide-layout-dashboard"
          :label="collapsed ? undefined : t('nav.dashboard')"
          :square="collapsed"
          color="neutral"
          variant="ghost"
          block
          class="justify-start"
        />
      </template>
    </UDashboardSidebar>

    <slot />
  </UDashboardGroup>
</template>
