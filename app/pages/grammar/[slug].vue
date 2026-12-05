<script setup lang="ts">
import type { LmsQuestionDto } from '#shared/utils/lms'
import type { GrammarLevel } from '#shared/utils/grammar'

const { t } = useI18n()
const route = useRoute()
const toast = useToast()
const slug = computed(() => String(route.params.slug ?? ''))

interface TopicGame {
  id: string
  title: string
  type: string | null
  questions: LmsQuestionDto[]
}

interface GrammarTopicDetail {
  id: string
  slug: string
  level: GrammarLevel
  title: string
  summary: string | null
  explanation: string | null
  mistakes: string | null
  status: string
  author: string | null
  publishedAt: string | null
  editable: boolean
  games: TopicGame[]
  progress: { best: Record<string, number>, stars: number, plays: number } | null
  signedIn: boolean
  theme?: string | null
  coverUrl?: string | null
  backgroundUrl?: string | null
}

const { data: topic, refresh, error } = await useFetch<GrammarTopicDetail>(() => `/api/grammar/${encodeURIComponent(slug.value)}`)
if (error.value) throw createError({ statusCode: 404, message: t('grammar.notFound'), fatal: true })

useSeoMeta({
  title: () => topic.value ? `${topic.value.title} (${topic.value.level}) · ${t('grammar.islandTitle')}` : t('grammar.islandTitle'),
  description: () => topic.value?.summary || t('grammar.islandSubtitle')
})

const activeTab = ref<'rule' | 'games'>('rule')
const tabItems = computed(() => [
  { label: t('grammar.tabRule'), value: 'rule', icon: 'i-lucide-book-open' },
  { label: `${t('grammar.tabGames')} (${playableGames.value.length})`, value: 'games', icon: 'i-lucide-gamepad-2' }
])

const playableGames = computed(() => (topic.value?.games ?? []).filter(g => g.questions.length > 0))
const totalQuestions = computed(() => playableGames.value.reduce((s, g) => s + g.questions.length, 0))

const playing = ref<{ gameId: string | null, title: string, questions: LmsQuestionDto[] } | null>(null)

function startGame(g: TopicGame) {
  if (!g.questions.length) return
  playing.value = { gameId: g.id, title: g.title, questions: g.questions }
  if (import.meta.client) window.scrollTo({ top: 0, behavior: 'smooth' })
}

function startMixedPractice() {
  const pool = playableGames.value.flatMap(g => g.questions)
  if (!pool.length) return
  const shuffled = [...pool]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!]
  }
  playing.value = {
    gameId: null,
    title: t('grammar.mixedPractice'),
    questions: shuffled.slice(0, GRAMMAR_PRACTICE_SIZE)
  }
  if (import.meta.client) window.scrollTo({ top: 0, behavior: 'smooth' })
}

function onFinished(res: { percent: number, stars: number | null, best: Record<string, number> | null }) {
  if (topic.value && res.best && res.stars !== null) {
    topic.value.progress = {
      best: res.best,
      stars: res.stars,
      plays: (topic.value.progress?.plays ?? 0) + 1
    }
  }
}

function exitGame() {
  playing.value = null
  void refresh()
}

const downloadingPdf = ref(false)
async function downloadPdf() {
  if (!topic.value) return
  if (!topic.value.signedIn) {
    await navigateTo(`/login?next=${encodeURIComponent(route.fullPath)}`)
    return
  }
  downloadingPdf.value = true
  try {
    const ws = await $fetch<GrammarWorksheetData>(`/api/grammar/${encodeURIComponent(topic.value.slug)}/worksheet`)
    await downloadGrammarWorksheetPdf(ws)
    toast.add({ title: t('grammar.pdfReady'), color: 'success', icon: 'i-lucide-file-check' })
  } catch (e) {
    toast.add({ title: t('grammar.pdfFailed'), description: errorMessage(e), color: 'error' })
  } finally {
    downloadingPdf.value = false
  }
}

/** The topic's theme (and background picture) frames its games, as in the studio. */
const canvas = computed(() => canvasBackground(normalizeKahootTheme(topic.value?.theme), topic.value?.backgroundUrl))
const bestOf = (key: string) => topic.value?.progress?.best?.[key] ?? null
</script>

<template>
  <div
    v-if="topic"
    class="mx-auto max-w-5xl px-4 sm:px-6 py-6 sm:py-8 flex flex-col gap-6"
  >
    <!-- Active Interactive Game Stage -->
    <div
      v-if="playing"
      class="rounded-[var(--card-radius)] p-2 sm:p-5"
      :style="{ background: canvas }"
    >
      <div class="rounded-xl bg-default/95 backdrop-blur-sm p-3 sm:p-5 shadow-lg">
        <GrammarGamePlayer
          :slug="topic.slug"
          :game-id="playing.gameId"
          :title="playing.title"
          :questions="playing.questions"
          :signed-in="topic.signedIn"
          @finished="onFinished"
          @exit="exitGame"
        />
      </div>
    </div>

    <!-- Topic Studio (Rule + Games + PDF Worksheet) -->
    <template v-else>
      <div class="flex items-center justify-between gap-2">
        <UButton
          :label="t('grammar.backToIsland')"
          icon="i-lucide-arrow-left"
          color="neutral"
          variant="ghost"
          size="sm"
          :to="`/grammar?level=${topic.level}`"
        />
        <div class="flex items-center gap-2">
          <UButton
            v-if="topic.editable"
            :label="t('common.edit')"
            icon="i-lucide-pencil"
            color="neutral"
            variant="outline"
            size="sm"
            :to="`/teacher/grammar/${topic.id}`"
          />
          <UButton
            :label="topic.signedIn ? t('grammar.downloadPdf') : t('grammar.signInForPdf')"
            icon="i-lucide-file-down"
            color="primary"
            variant="soft"
            size="sm"
            :loading="downloadingPdf"
            data-testid="grammar-download-pdf"
            @click="downloadPdf"
          />
        </div>
      </div>

      <!-- Draft / Pending preview banner -->
      <UAlert
        v-if="topic.status !== 'PUBLISHED'"
        color="warning"
        variant="soft"
        icon="i-lucide-eye"
        :title="t('grammar.previewBanner', { status: t(`grammar.status.${topic.status}`) })"
      />

      <!-- Topic Hero Card -->
      <section
        class="rounded-3xl border border-default bg-gradient-to-br p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-5"
        :class="GRAMMAR_ISLAND_META[topic.level]?.gradient ?? ''"
      >
        <div class="flex flex-col gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <UBadge
              :label="`${GRAMMAR_ISLAND_META[topic.level]?.emoji ?? '🏝️'} ${topic.level}`"
              color="primary"
              variant="solid"
            />
            <span
              v-if="topic.author"
              class="text-xs font-semibold text-muted"
            >
              {{ t('grammar.byAuthor', { name: topic.author }) }}
            </span>
          </div>
          <h1 class="text-2xl sm:text-4xl font-black text-highlighted tracking-tight">
            {{ topic.title }}
          </h1>
          <p
            v-if="topic.summary"
            class="text-sm sm:text-base text-toned max-w-2xl"
          >
            {{ topic.summary }}
          </p>
        </div>

        <div class="flex flex-col items-start md:items-end gap-3 shrink-0">
          <div
            v-if="topic.signedIn"
            class="flex items-center gap-1 rounded-2xl border border-default bg-default/90 px-4 py-2"
          >
            <UIcon
              v-for="s in 3"
              :key="s"
              name="i-lucide-star"
              class="size-6"
              :class="s <= (topic.progress?.stars ?? 0) ? 'text-amber-400 fill-amber-400' : 'text-muted/30'"
            />
          </div>
          <UButton
            v-if="playableGames.length"
            :label="t('grammar.startPractice')"
            icon="i-lucide-play"
            color="primary"
            size="lg"
            @click="activeTab = 'games'"
          />
        </div>
      </section>

      <!-- Rule vs Games Tabs -->
      <UTabs
        v-model="activeTab"
        :items="tabItems"
        :content="false"
        class="w-full sm:w-fit"
      />

      <!-- RULE & COMMON MISTAKES -->
      <div
        v-if="activeTab === 'rule'"
        class="flex flex-col gap-5"
      >
        <UCard v-if="topic.explanation">
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <h2 class="font-extrabold text-lg text-highlighted flex items-center gap-2">
                <UIcon
                  name="i-lucide-book-open"
                  class="size-5 text-primary"
                />
                {{ t('grammar.ruleHeading') }}
              </h2>
              <UButton
                :label="t('grammar.downloadPdf')"
                icon="i-lucide-file-down"
                color="neutral"
                variant="ghost"
                size="xs"
                :loading="downloadingPdf"
                @click="downloadPdf"
              />
            </div>
          </template>
          <!-- eslint-disable vue/no-v-html -->
          <div
            class="grammar-prose prose prose-sm sm:prose-base dark:prose-invert max-w-none"
            v-html="topic.explanation"
          />
          <!-- eslint-enable vue/no-v-html -->
        </UCard>

        <UCard
          v-if="topic.mistakes"
          class="border-rose-500/30 bg-rose-50/40 dark:bg-rose-950/20"
        >
          <template #header>
            <h2 class="font-extrabold text-lg text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <UIcon
                name="i-lucide-alert-triangle"
                class="size-5"
              />
              {{ t('grammar.mistakesHeading') }}
            </h2>
          </template>
          <!-- eslint-disable vue/no-v-html -->
          <div
            class="grammar-prose prose prose-sm sm:prose-base dark:prose-invert max-w-none"
            v-html="topic.mistakes"
          />
          <!-- eslint-enable vue/no-v-html -->
        </UCard>

        <div
          v-if="playableGames.length"
          class="flex justify-end"
        >
          <UButton
            :label="t('grammar.goToGames')"
            icon="i-lucide-gamepad-2"
            size="lg"
            color="primary"
            @click="activeTab = 'games'"
          />
        </div>
      </div>

      <!-- INTERACTIVE GAMES + MIXED PRACTICE -->
      <div
        v-else
        class="flex flex-col gap-4"
      >
        <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <button
            v-for="g in playableGames"
            :key="g.id"
            type="button"
            class="rounded-2xl border-2 border-default bg-default hover:border-primary hover:shadow-md p-5 text-start transition cursor-pointer flex flex-col gap-3 group"
            data-testid="grammar-game-card"
            @click="startGame(g)"
          >
            <div class="flex items-start justify-between gap-2">
              <span class="grid place-items-center size-11 rounded-xl bg-primary/10 text-primary group-hover:bg-primary group-hover:text-white transition">
                <UIcon
                  :name="grammarGameIcon(g.type)"
                  class="size-6"
                />
              </span>
              <UBadge
                v-if="bestOf(g.id) !== null"
                :label="`${bestOf(g.id)}%`"
                :color="(bestOf(g.id) ?? 0) >= 80 ? 'success' : 'warning'"
                variant="soft"
              />
            </div>

            <div class="flex-1">
              <h3 class="font-extrabold text-base text-highlighted group-hover:text-primary transition">
                {{ g.title }}
              </h3>
              <p class="text-xs text-muted mt-0.5">
                {{ t('grammar.questionCount', { n: g.questions.length }, g.questions.length) }}
              </p>
            </div>

            <div class="flex items-center justify-between text-xs font-bold text-primary pt-1">
              <span>{{ bestOf(g.id) !== null ? t('grammar.playAgain') : t('grammar.playNow') }}</span>
              <UIcon
                name="i-lucide-arrow-right"
                class="size-4 group-hover:translate-x-0.5 transition"
              />
            </div>
          </button>

          <!-- Mixed Practice Card -->
          <button
            v-if="playableGames.length >= 2"
            type="button"
            class="rounded-2xl border-2 border-primary/40 bg-primary/5 hover:border-primary hover:shadow-md p-5 text-start transition cursor-pointer flex flex-col gap-3 group"
            data-testid="grammar-mixed-practice"
            @click="startMixedPractice"
          >
            <div class="flex items-start justify-between gap-2">
              <span class="grid place-items-center size-11 rounded-xl bg-primary text-white">
                <UIcon
                  name="i-lucide-shuffle"
                  class="size-6"
                />
              </span>
              <UBadge
                v-if="bestOf('practice') !== null"
                :label="`${bestOf('practice')}%`"
                color="primary"
                variant="solid"
              />
            </div>

            <div class="flex-1">
              <h3 class="font-extrabold text-base text-highlighted">
                {{ t('grammar.mixedPractice') }}
              </h3>
              <p class="text-xs text-muted mt-0.5">
                {{ t('grammar.mixedPracticeDesc', { n: Math.min(10, totalQuestions) }) }}
              </p>
            </div>

            <div class="flex items-center justify-between text-xs font-bold text-primary pt-1">
              <span>{{ t('grammar.playNow') }}</span>
              <UIcon
                name="i-lucide-arrow-right"
                class="size-4 group-hover:translate-x-0.5 transition"
              />
            </div>
          </button>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.grammar-prose :deep(table) {
  width: 100%;
  border-collapse: collapse;
  margin: 1rem 0;
  font-size: 0.925rem;
}
.grammar-prose :deep(th),
.grammar-prose :deep(td) {
  border: 1px solid var(--ui-border);
  padding: 0.5rem 0.75rem;
  text-align: left;
}
.grammar-prose :deep(th) {
  background: var(--ui-bg-elevated);
  font-weight: 700;
}
.grammar-prose :deep(strong) {
  color: var(--ui-primary);
}
</style>
