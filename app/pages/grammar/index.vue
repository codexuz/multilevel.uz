<script setup lang="ts">
import type { GrammarLevel } from '#shared/utils/grammar'

definePageMeta({ guestLayout: true })

const { t } = useI18n()
const { me, loggedIn } = useMe()
const route = useRoute()
const router = useRouter()

useSeoMeta({
  title: () => t('grammar.islandTitle'),
  description: () => t('grammar.islandSubtitle')
})

interface IslandTopic {
  id: string
  slug: string
  level: GrammarLevel
  title: string
  summary: string | null
  position: number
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

// Default to query ?level=B1, or the first level that has published topics, or A1.
const firstNonEmpty = computed<GrammarLevel>(() => {
  const q = String(route.query.level ?? '').toUpperCase() as GrammarLevel
  if (GRAMMAR_LEVELS.includes(q)) return q
  const hit = data.value.levels.find(l => l.topics.length > 0)
  return hit?.level ?? 'A1'
})

const activeLevel = ref<GrammarLevel>(firstNonEmpty.value)
watch(firstNonEmpty, (v) => {
  if (!route.query.level) activeLevel.value = v
})

function pickLevel(level: GrammarLevel) {
  activeLevel.value = level
  router.replace({ query: { ...route.query, level } })
}

const currentIsland = computed(() => data.value.levels.find(l => l.level === activeLevel.value) ?? { level: activeLevel.value, topics: [] })
const islandMeta = computed(() => GRAMMAR_ISLAND_META[activeLevel.value])

const totalStars = computed(() => {
  let earned = 0
  let possible = 0
  for (const lvl of data.value.levels) {
    for (const tp of lvl.topics) {
      possible += 3
      earned += tp.stars ?? 0
    }
  }
  return { earned, possible }
})

function levelStars(lvl: IslandLevel) {
  return lvl.topics.reduce((sum, tp) => sum + (tp.stars ?? 0), 0)
}

/** Gentle winding offset along the island path on larger screens. */
function pathOffsetClass(idx: number): string {
  const mod = idx % 4
  if (mod === 1) return 'sm:translate-x-10'
  if (mod === 3) return 'sm:-translate-x-10'
  return ''
}
</script>

<template>
  <div class="mx-auto max-w-5xl px-4 sm:px-6 py-6 sm:py-8 flex flex-col gap-6">
    <!-- Hero header -->
    <section
      class="rounded-3xl border border-default bg-gradient-to-br p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5"
      :class="islandMeta.gradient"
    >
      <div class="flex flex-col gap-2 max-w-xl">
        <div class="flex items-center gap-2">
          <span class="text-3xl">{{ islandMeta.emoji }}</span>
          <UBadge
            :label="t('grammar.badge')"
            color="primary"
            variant="soft"
          />
        </div>
        <h1 class="text-3xl sm:text-4xl font-black text-highlighted tracking-tight">
          {{ t('grammar.islandTitle') }}
        </h1>
        <p class="text-sm sm:text-base text-toned">
          {{ t('grammar.islandSubtitle') }}
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-3 shrink-0">
        <div
          v-if="loggedIn && totalStars.possible > 0"
          class="rounded-2xl border border-default bg-default/90 px-4 py-2.5 flex items-center gap-2.5 shadow-xs"
        >
          <UIcon
            name="i-lucide-star"
            class="size-6 text-amber-400 fill-amber-400"
          />
          <div>
            <p class="font-mono text-lg font-black text-highlighted leading-none">
              {{ totalStars.earned }} / {{ totalStars.possible }}
            </p>
            <p class="text-[11px] text-muted">
              {{ t('grammar.starsEarned') }}
            </p>
          </div>
        </div>

        <UButton
          v-if="isTeacherOrAdmin"
          :label="t('grammar.manageTopics')"
          icon="i-lucide-pen-tool"
          color="primary"
          to="/teacher/grammar"
        />
        <UButton
          v-else-if="!loggedIn"
          :label="t('grammar.signInForPdf')"
          icon="i-lucide-file-down"
          color="primary"
          variant="soft"
          :to="`/login?next=${encodeURIComponent(route.fullPath)}`"
        />
      </div>
    </section>

    <!-- CEFR Level Island Picker (A1 - C1) -->
    <div class="grid grid-cols-5 gap-2 sm:gap-3">
      <button
        v-for="lvl in data.levels"
        :key="lvl.level"
        type="button"
        class="rounded-2xl border-2 p-2.5 sm:p-3.5 transition cursor-pointer flex flex-col items-center gap-1 text-center"
        :class="activeLevel === lvl.level
          ? 'border-primary bg-primary/10 shadow-sm'
          : 'border-default bg-default hover:border-accented'"
        :data-testid="`grammar-level-${lvl.level}`"
        @click="pickLevel(lvl.level)"
      >
        <span class="text-xl sm:text-2xl">{{ GRAMMAR_ISLAND_META[lvl.level].emoji }}</span>
        <span class="font-black text-base sm:text-lg text-highlighted">{{ lvl.level }}</span>
        <span class="text-[11px] text-muted hidden sm:inline">
          {{ t('grammar.topicCount', { n: lvl.topics.length }, lvl.topics.length) }}
        </span>
        <span
          v-if="loggedIn && lvl.topics.length"
          class="inline-flex items-center gap-0.5 text-[11px] font-bold text-amber-500"
        >
          <UIcon
            name="i-lucide-star"
            class="size-3 fill-amber-400"
          />
          {{ levelStars(lvl) }}
        </span>
      </button>
    </div>

    <!-- Winding Island Topic Path -->
    <section
      v-if="currentIsland.topics.length"
      class="relative py-4 flex flex-col items-center gap-5"
    >
      <!-- Subtle center island path line -->
      <div
        class="hidden sm:block absolute top-8 bottom-8 left-1/2 -translate-x-1/2 w-1 border-l-2 border-dashed border-default pointer-events-none"
      />

      <NuxtLink
        v-for="(tp, idx) in currentIsland.topics"
        :key="tp.id"
        :to="`/grammar/${tp.slug}`"
        class="relative z-10 w-full max-w-xl rounded-2xl border-2 bg-default p-4 sm:p-5 transition hover:shadow-md hover:-translate-y-0.5 flex items-center gap-4 group"
        :class="[
          pathOffsetClass(idx),
          (tp.stars ?? 0) === 3
            ? 'border-amber-400/70'
            : tp.started
              ? 'border-primary/60'
              : 'border-default hover:border-primary/50'
        ]"
        data-testid="grammar-topic-node"
      >
        <!-- Stepping-stone stop circle -->
        <div
          class="size-13 sm:size-14 rounded-2xl grid place-items-center font-mono text-xl font-black shrink-0 shadow-xs transition group-hover:scale-105"
          :class="(tp.stars ?? 0) === 3
            ? 'bg-amber-400 text-amber-950'
            : tp.started
              ? 'bg-primary text-white'
              : 'bg-elevated text-highlighted'"
        >
          <UIcon
            v-if="(tp.stars ?? 0) === 3"
            name="i-lucide-crown"
            class="size-7"
          />
          <span v-else>{{ idx + 1 }}</span>
        </div>

        <div class="min-w-0 flex-1 flex flex-col gap-1">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="font-extrabold text-base sm:text-lg text-highlighted group-hover:text-primary transition truncate">
              {{ tp.title }}
            </h2>
            <UBadge
              v-if="tp.started && (tp.stars ?? 0) < 2"
              :label="t('grammar.practiceAgain')"
              color="warning"
              variant="soft"
              size="xs"
            />
          </div>
          <p
            v-if="tp.summary"
            class="text-xs sm:text-sm text-muted line-clamp-2"
          >
            {{ tp.summary }}
          </p>
          <div class="flex flex-wrap items-center gap-3 text-xs text-dimmed pt-0.5">
            <span class="inline-flex items-center gap-1">
              <UIcon
                name="i-lucide-gamepad-2"
                class="size-3.5"
              />
              {{ t('grammar.gameCount', { n: tp.games }, tp.games) }}
            </span>
            <span
              v-if="tp.author"
              class="inline-flex items-center gap-1"
            >
              <UIcon
                name="i-lucide-user"
                class="size-3.5"
              />
              {{ tp.author }}
            </span>
          </div>
        </div>

        <!-- 3-star progress indicator -->
        <div class="flex flex-col items-end gap-1.5 shrink-0">
          <div
            v-if="tp.stars !== null"
            class="flex items-center gap-0.5"
          >
            <UIcon
              v-for="s in 3"
              :key="s"
              name="i-lucide-star"
              class="size-4 sm:size-5"
              :class="s <= tp.stars ? 'text-amber-400 fill-amber-400' : 'text-muted/30'"
            />
          </div>
          <UIcon
            name="i-lucide-chevron-right"
            class="size-5 text-muted group-hover:text-primary transition"
          />
        </div>
      </NuxtLink>
    </section>

    <!-- Empty Island State -->
    <UEmpty
      v-else-if="status !== 'pending'"
      icon="i-lucide-compass"
      :title="t('grammar.emptyIslandTitle', { level: activeLevel })"
      :description="t('grammar.emptyIslandDesc')"
      :actions="isTeacherOrAdmin ? [{ label: t('grammar.createFirstTopic'), icon: 'i-lucide-sparkles', to: '/teacher/grammar' }] : []"
    />
  </div>
</template>
