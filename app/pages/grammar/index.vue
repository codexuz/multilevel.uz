<script setup lang="ts">
import type { GrammarLevel } from '#shared/utils/grammar'

/**
 * Grammar Island as a lesson index: every featured topic, grouped by CEFR level, as one scrolling list
 * of lesson cards. A level chip narrows it to one level; search narrows it by title and summary.
 */
const { t } = useI18n()
const { me, loggedIn } = useMe()
const route = useRoute()
const router = useRouter()

useSeoMeta({
  title: () => t('grammar.islandTitle'),
  description: () => t('grammar.lesson.subtitle')
})

interface IslandTopic {
  id: string
  slug: string
  level: GrammarLevel
  title: string
  summary: string | null
  position: number
  theme: string | null
  coverUrl: string | null
  author: string | null
  games: number
  stars: number | null
  started: boolean
}
interface IslandLevel {
  level: GrammarLevel
  topics: IslandTopic[]
}

const { data, status } = await useFetch<{ levels: IslandLevel[], signedIn: boolean }>('/api/grammar', {
  default: () => ({ levels: GRAMMAR_LEVELS.map(level => ({ level, topics: [] })), signedIn: false })
})

const isTeacherOrAdmin = computed(() => {
  const area = areaOf(me.value?.role)
  return area === 'teacher' || area === 'admin'
})

const activeLevel = computed<GrammarLevel | null>(() => {
  const q = String(route.query.level ?? '').toUpperCase() as GrammarLevel
  return GRAMMAR_LEVELS.includes(q) ? q : null
})
function pickLevel(level: GrammarLevel | null) {
  const { level: _drop, ...rest } = route.query
  router.replace({ query: level ? { ...rest, level } : rest })
}

const search = ref('')
const needle = computed(() => search.value.trim().toLowerCase())

const sections = computed(() => data.value.levels
  .filter(l => !activeLevel.value || l.level === activeLevel.value)
  .map(l => ({
    level: l.level,
    topics: needle.value
      ? l.topics.filter(tp => `${tp.title} ${tp.summary ?? ''}`.toLowerCase().includes(needle.value))
      : l.topics
  }))
  .filter(l => l.topics.length || (!needle.value && activeLevel.value)))

const total = computed(() => data.value.levels.reduce((n, l) => n + l.topics.length, 0))
const stars = computed(() => {
  let earned = 0
  for (const l of data.value.levels) for (const tp of l.topics) earned += tp.stars ?? 0
  return { earned, possible: total.value * 3 }
})

function progressOf(tp: IslandTopic) {
  if ((tp.stars ?? 0) === 3) return { label: t('grammar.lesson.mastered'), class: 'text-success' }
  if (tp.started) return { label: t('grammar.lesson.inProgress'), class: 'text-primary' }
  return null
}
const swatch = (tp: IslandTopic) => getKahootTheme(normalizeKahootTheme(tp.theme)).swatchStyle
</script>

<template>
  <AppPage
    :title="t('grammar.islandTitle')"
    icon="i-lucide-compass"
  >
    <template
      v-if="isTeacherOrAdmin"
      #actions
    >
      <UButton
        :label="t('grammar.manageTopics')"
        icon="i-lucide-pen-tool"
        color="neutral"
        variant="outline"
        to="/teacher/library?kind=GRAMMAR"
      />
    </template>

    <div class="flex flex-col gap-6 max-w-4xl">
      <header class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div class="flex flex-col gap-1.5 max-w-2xl">
          <h1 class="text-2xl sm:text-3xl font-black tracking-tight text-highlighted text-balance">
            {{ t('grammar.lesson.title') }}
          </h1>
          <p class="text-sm sm:text-base text-muted text-pretty">
            {{ t('grammar.lesson.subtitle') }}
          </p>
        </div>
        <div
          v-if="loggedIn && stars.possible"
          class="flex items-center gap-2 shrink-0 text-sm"
        >
          <UIcon
            name="i-lucide-star"
            class="size-5 text-amber-400"
          />
          <span class="font-black tabular-nums text-highlighted">{{ stars.earned }}<span class="text-muted font-semibold"> / {{ stars.possible }}</span></span>
          <span class="text-muted">{{ t('grammar.starsEarned') }}</span>
        </div>
      </header>

      <div class="sticky -top-4 sm:-top-6 z-10 py-3 bg-default/95 backdrop-blur border-b border-default flex flex-col md:flex-row md:items-center gap-3">
        <div
          class="flex gap-1.5 overflow-x-auto [scrollbar-width:none]"
          role="tablist"
          :aria-label="t('grammar.level')"
        >
          <button
            v-for="lv in [null, ...GRAMMAR_LEVELS]"
            :key="lv ?? 'all'"
            type="button"
            role="tab"
            :aria-selected="activeLevel === lv"
            class="shrink-0 rounded-full px-3.5 py-1.5 text-sm font-bold ring-1 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            :class="activeLevel === lv ? 'bg-primary text-inverted ring-primary' : 'bg-default text-toned ring-default hover:ring-accented hover:text-highlighted'"
            :data-testid="`grammar-level-${lv ?? 'all'}`"
            @click="pickLevel(lv)"
          >
            {{ lv ?? t('grammar.lesson.all') }}
          </button>
        </div>
        <UInput
          v-model="search"
          icon="i-lucide-search"
          :placeholder="t('grammar.lesson.search')"
          class="md:ms-auto md:w-64"
          :aria-label="t('grammar.lesson.search')"
          data-testid="grammar-search"
        />
      </div>

      <section
        v-for="sec in sections"
        :key="sec.level"
        class="flex flex-col gap-3"
        :aria-labelledby="`lvl-${sec.level}`"
      >
        <div class="flex items-baseline gap-2.5">
          <h2
            :id="`lvl-${sec.level}`"
            class="text-lg font-extrabold text-highlighted"
          >
            <span
              class="inline-block me-1.5 rounded-md px-1.5 py-0.5 text-sm font-black text-white align-[2px]"
              :style="{ backgroundColor: GRAMMAR_ISLAND_META[sec.level].color }"
            >{{ sec.level }}</span>{{ t(`grammar.lesson.levels.${sec.level}`) }}
          </h2>
          <span class="text-sm text-muted">{{ t('grammar.lesson.count', { n: sec.topics.length }, sec.topics.length) }}</span>
        </div>

        <ol
          v-if="sec.topics.length"
          class="flex flex-col divide-y divide-default rounded-[var(--card-radius)] ring-1 ring-default bg-default overflow-hidden"
        >
          <li
            v-for="(tp, idx) in sec.topics"
            :key="tp.id"
          >
            <NuxtLink
              :to="`/grammar/${tp.slug}`"
              class="group flex items-center gap-4 p-3 sm:p-4 hover:bg-elevated/50 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              data-testid="grammar-topic-node"
            >
              <div
                class="relative size-16 sm:w-24 sm:h-16 shrink-0 rounded-lg overflow-hidden grid place-items-center"
                :style="tp.coverUrl ? undefined : { background: swatch(tp) }"
              >
                <img
                  v-if="tp.coverUrl"
                  :src="tp.coverUrl"
                  alt=""
                  loading="lazy"
                  class="size-full object-cover"
                >
                <span
                  v-else
                  class="font-black text-xl text-white/95 tabular-nums drop-shadow-sm"
                >{{ idx + 1 }}</span>
              </div>
              <div class="min-w-0 flex-1 flex flex-col gap-0.5">
                <h3 class="font-extrabold text-highlighted group-hover:text-primary transition-colors leading-snug">
                  {{ tp.title }}
                </h3>
                <p
                  v-if="tp.summary"
                  class="text-sm text-muted line-clamp-1 sm:line-clamp-2"
                >
                  {{ tp.summary }}
                </p>
                <p class="flex flex-wrap items-center gap-x-1.5 text-xs text-dimmed pt-0.5">
                  <span>{{ t('grammar.gameCount', { n: tp.games }, tp.games) }}</span>
                  <template v-if="tp.author">
                    <span aria-hidden="true">·</span>
                    <span>{{ t('grammar.byAuthor', { name: tp.author }) }}</span>
                  </template>
                  <template v-if="progressOf(tp)">
                    <span aria-hidden="true">·</span>
                    <span
                      class="font-bold"
                      :class="progressOf(tp)!.class"
                    >{{ progressOf(tp)!.label }}</span>
                  </template>
                </p>
              </div>
              <div
                v-if="tp.stars !== null"
                class="hidden sm:flex items-center gap-0.5 shrink-0"
                :aria-label="`${tp.stars} / 3`"
              >
                <UIcon
                  v-for="s in 3"
                  :key="s"
                  name="i-lucide-star"
                  class="size-4"
                  :class="s <= tp.stars ? 'text-amber-400' : 'text-muted/30'"
                />
              </div>
              <UIcon
                name="i-lucide-chevron-right"
                class="size-5 shrink-0 text-dimmed group-hover:text-primary group-hover:translate-x-0.5 transition"
              />
            </NuxtLink>
          </li>
        </ol>

        <UEmpty
          v-else
          icon="i-lucide-compass"
          variant="naked"
          :title="t('grammar.emptyIslandTitle', { level: sec.level })"
          :description="t('grammar.emptyIslandDesc')"
          :actions="isTeacherOrAdmin ? [{ label: t('grammar.createFirstTopic'), icon: 'i-lucide-sparkles', to: '/teacher/library?new=GRAMMAR' }] : []"
        />
      </section>

      <UEmpty
        v-if="!sections.length && status !== 'pending'"
        icon="i-lucide-search-x"
        :title="needle ? t('grammar.lesson.noMatch', { q: search.trim() }) : t('grammar.emptyIslandDesc')"
        :actions="needle ? [{ label: t('grammar.lesson.clear'), icon: 'i-lucide-x', color: 'neutral', variant: 'outline', onClick: () => { search = '' } }] : []"
      />
    </div>
  </AppPage>
</template>
