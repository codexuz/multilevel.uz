<script setup lang="ts">
import type { LmsQuestionDto } from '#shared/utils/lms'
import type { GrammarLevel } from '#shared/utils/grammar'

/**
 * One grammar lesson, read top to bottom like an article: the rule, the common mistakes, then
 * practice (the games play in place), then more lessons at the same level. On a wide screen a
 * sticky side column holds the learner's stars and an "On this page" outline.
 */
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
interface DiscoverTopic { id: string, kind: string, slug?: string, title: string, description: string | null, coverUrl: string | null, theme: string | null, itemCount: number }

const { data: topic, refresh, error } = await useFetch<GrammarTopicDetail>(() => `/api/grammar/${encodeURIComponent(slug.value)}`)
if (error.value) throw createError({ statusCode: 404, message: t('grammar.notFound'), fatal: true })

const discoverTo = computed(() => `/discover?kind=grammar&level=${topic.value?.level ?? ''}`)
const { data: sameLevel } = useLazyFetch<{ items: DiscoverTopic[] }>('/api/discover', {
  query: computed(() => ({ kind: 'grammar', level: topic.value?.level })),
  server: false
})
const more = computed(() => (sameLevel.value?.items ?? [])
  .filter(tp => tp.kind === 'grammar' && tp.slug && tp.slug !== topic.value?.slug)
  .slice(0, 4))

useSeoMeta({
  title: () => topic.value ? `${topic.value.title} (${topic.value.level})` : t('discover.kindGrammar'),
  description: () => topic.value?.summary || t('grammar.lesson.subtitle')
})

const levelColor = computed(() => GRAMMAR_ISLAND_META[topic.value?.level ?? 'A1'].color)
const crumbs = computed(() => topic.value
  ? [
      { label: t('discover.nav'), to: '/discover' },
      { label: `${t('discover.kindGrammar')} · ${topic.value.level}`, to: discoverTo.value },
      { label: topic.value.title }
    ]
  : [])

const playableGames = computed(() => (topic.value?.games ?? []).filter(g => g.questions.length > 0))
const totalQuestions = computed(() => playableGames.value.reduce((s, g) => s + g.questions.length, 0))
const bestOf = (key: string) => topic.value?.progress?.best?.[key] ?? null

// ---------- the rule, with ids on its headings for the outline ----------
const decode = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, '\'').trim()
const rule = computed(() => {
  const toc: { id: string, label: string }[] = []
  let n = 0
  const html = (topic.value?.explanation ?? '')
    .replace(/<(h[2-4])([^>]*)>([\s\S]*?)<\/\1>/gi, (_m, tag: string, attrs: string, inner: string) => {
      const id = `rule-${++n}`
      const label = decode(inner)
      if (label) toc.push({ id, label })
      return `<${tag} id="${id}"${attrs.replace(/\s+id="[^"]*"/i, '')}>${inner}</${tag}>`
    })
    .replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, m => `<div class="lesson-table-wrap">${m}</div>`)
  return { html, toc, empty: !decode(html) }
})

/** "✗ wrong → ✓ right (why)" lines: the wrong form struck out in red, the right one in green. */
const mistakesHtml = computed(() => (topic.value?.mistakes ?? '').replace(
  /[✗✘×]\s*([^→<]+?)\s*(?:→|->)\s*[✓✔]\s*([^(<]+)/g,
  (_m, bad: string, good: string) => `<span class="m-bad">${bad.trim()}</span> <span class="m-arrow" aria-hidden="true">→</span> <span class="m-good">${good.trim()}</span> `
))

const outline = computed(() => [
  { id: 'rule', label: t('grammar.lesson.rule'), children: rule.value.toc },
  ...(topic.value?.mistakes ? [{ id: 'mistakes', label: t('grammar.lesson.mistakes'), children: [] }] : []),
  { id: 'practice', label: t('grammar.lesson.practice'), children: [] }
])

const active = ref('rule')
function go(id: string) {
  const reduce = import.meta.client && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  document.getElementById(id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  active.value = id
  // The clicked entry stays lit while the smooth scroll passes the sections above it.
  pinnedUntil = Date.now() + 1000
}
let pinnedUntil = 0
let observer: IntersectionObserver | null = null
function observe() {
  observer?.disconnect()
  const ids = outline.value.flatMap(o => [o.id, ...o.children.map(c => c.id)])
  observer = new IntersectionObserver((entries) => {
    const hit = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
    if (hit && Date.now() > pinnedUntil) active.value = hit.target.id
  }, { rootMargin: '0px 0px -65% 0px' })
  for (const id of ids) {
    const el = document.getElementById(id)
    if (el) observer.observe(el)
  }
}
onMounted(() => nextTick(observe))
watch(() => topic.value?.explanation, () => nextTick(observe))
onBeforeUnmount(() => observer?.disconnect())

// ---------- practice ----------
const playing = ref<{ gameId: string | null, title: string, questions: LmsQuestionDto[] } | null>(null)

function play(next: NonNullable<typeof playing.value>) {
  playing.value = next
  nextTick(() => go('practice'))
}
function startGame(g: TopicGame) {
  if (g.questions.length) play({ gameId: g.id, title: g.title, questions: g.questions })
}
function startMixedPractice() {
  const pool = [...playableGames.value.flatMap(g => g.questions)]
  if (!pool.length) return
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j]!, pool[i]!]
  }
  play({ gameId: null, title: t('grammar.mixedPractice'), questions: pool.slice(0, GRAMMAR_PRACTICE_SIZE) })
}
function startPractice() {
  const first = playableGames.value[0]
  if (playableGames.value.length >= 2) startMixedPractice()
  else if (first) startGame(first)
}
function onFinished(res: { percent: number, stars: number | null, best: Record<string, number> | null }) {
  if (topic.value && res.best && res.stars !== null) {
    topic.value.progress = { best: res.best, stars: res.stars, plays: (topic.value.progress?.plays ?? 0) + 1 }
  }
}
function exitGame() {
  playing.value = null
  void refresh()
}

// Full screen: the round over the whole window in the topic's colours, and the browser's own full
// screen where it has one (not iPhone Safari), so nothing else is in view. Esc, or leaving the
// browser's full screen, brings it back into the page.
const immersive = ref(false)
const stage = ref<HTMLElement | null>(null)
let nativeFull = false
async function setImmersive(on: boolean) {
  immersive.value = on
  if (on) {
    await nextTick()
    const el = document.documentElement
    if (el.requestFullscreen && !document.fullscreenElement) {
      nativeFull = await el.requestFullscreen({ navigationUI: 'hide' }).then(() => true, () => false)
    }
    // The layer itself takes focus (not the button), so Enter still checks the answer.
    stage.value?.focus({ preventScroll: true })
  } else {
    if (nativeFull && document.fullscreenElement) await document.exitFullscreen().catch(() => {})
    nativeFull = false
    await nextTick()
    document.querySelector<HTMLElement>('[data-testid="grammar-fullscreen"]')?.focus({ preventScroll: true })
  }
}
function onFullscreenChange() {
  if (!document.fullscreenElement && nativeFull) {
    nativeFull = false
    if (immersive.value) void setImmersive(false)
  }
}
function onImmersiveKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && immersive.value) {
    e.preventDefault()
    void setImmersive(false)
  }
}
watch(immersive, on => document.documentElement.classList.toggle('overflow-hidden', on))
watch(playing, (p) => {
  if (!p && immersive.value) void setImmersive(false)
})
onMounted(() => {
  document.addEventListener('fullscreenchange', onFullscreenChange)
  window.addEventListener('keydown', onImmersiveKey)
})
onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  window.removeEventListener('keydown', onImmersiveKey)
  document.documentElement.classList.remove('overflow-hidden')
  if (nativeFull && document.fullscreenElement) void document.exitFullscreen().catch(() => {})
})

const downloadingPdf = ref(false)
async function downloadPdf() {
  if (!topic.value) return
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
const stars = computed(() => topic.value?.progress?.stars ?? 0)
const status = computed(() => stars.value === 3
  ? { label: t('grammar.lesson.mastered'), class: 'text-success' }
  : topic.value?.progress
    ? { label: t('grammar.lesson.inProgress'), class: 'text-primary' }
    : { label: t('grammar.lesson.notStarted'), class: 'text-muted' })
const swatch = (theme: string | null) => getKahootTheme(normalizeKahootTheme(theme)).swatchStyle
</script>

<template>
  <AppPage
    v-if="topic"
    :title="t('discover.nav')"
    :back="discoverTo"
  >
    <template #actions>
      <UButton
        v-if="topic.editable"
        :label="t('common.edit')"
        icon="i-lucide-pencil"
        color="neutral"
        variant="outline"
        :to="`/teacher/grammar/${topic.id}`"
      />
      <UButton
        :label="t('grammar.downloadPdf')"
        icon="i-lucide-file-down"
        color="neutral"
        variant="outline"
        :loading="downloadingPdf"
        data-testid="grammar-download-pdf"
        @click="downloadPdf"
      />
    </template>

    <div class="grid lg:grid-cols-[minmax(0,1fr)_15rem] gap-8 xl:gap-14 items-start">
      <article class="min-w-0 w-full max-w-3xl flex flex-col gap-10">
        <header class="flex flex-col gap-4">
          <UBreadcrumb
            class="hidden sm:flex"
            :items="crumbs"
            :ui="{ link: 'text-xs sm:text-sm' }"
          />
          <UAlert
            v-if="topic.status !== 'PUBLISHED'"
            color="warning"
            variant="soft"
            icon="i-lucide-eye"
            :title="t('grammar.previewBanner', { status: t(`grammar.status.${topic.status}`) })"
          />
          <h1 class="text-3xl sm:text-4xl font-black tracking-tight text-highlighted text-balance leading-tight">
            {{ topic.title }}
          </h1>
          <p
            v-if="topic.summary"
            class="text-base sm:text-lg text-toned text-pretty max-w-2xl"
          >
            {{ topic.summary }}
          </p>
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <span
              class="rounded-md px-2 py-1 font-black text-white"
              :style="{ backgroundColor: levelColor }"
            >{{ topic.level }} · {{ t(`grammar.lesson.levels.${topic.level}`) }}</span>
            <span class="rounded-md px-2 py-1 font-bold bg-elevated text-toned">{{ t('grammar.gameCount', { n: playableGames.length }, playableGames.length) }}</span>
            <span class="rounded-md px-2 py-1 font-bold bg-elevated text-toned">{{ t('grammar.questionCount', { n: totalQuestions }, totalQuestions) }}</span>
            <span
              v-if="topic.author"
              class="text-muted ms-1"
            >{{ t('grammar.byAuthor', { name: topic.author }) }}</span>
          </div>
          <!-- Small screens: the side column's progress, inline. -->
          <div
            v-if="playableGames.length"
            class="lg:hidden flex items-center gap-3 rounded-[var(--card-radius)] ring-1 ring-default p-3"
          >
            <div class="flex items-center gap-0.5">
              <UIcon
                v-for="s in 3"
                :key="s"
                name="i-lucide-star"
                class="size-5"
                :class="s <= stars ? 'text-amber-400' : 'text-muted/30'"
              />
            </div>
            <span
              class="text-sm font-bold"
              :class="status.class"
            >{{ status.label }}</span>
            <UButton
              :label="t('grammar.lesson.startPractice')"
              icon="i-lucide-play"
              size="sm"
              class="ms-auto"
              @click="startPractice"
            />
          </div>
        </header>

        <img
          v-if="topic.coverUrl"
          :src="topic.coverUrl"
          alt=""
          class="w-full aspect-[21/9] object-cover rounded-[var(--card-radius)] -mt-4"
        >

        <section
          id="rule"
          class="scroll-mt-4 flex flex-col gap-4"
        >
          <h2 class="lesson-h2">
            {{ t('grammar.lesson.rule') }}
          </h2>
          <!-- eslint-disable vue/no-v-html -->
          <div
            v-if="!rule.empty"
            class="lesson-prose"
            v-html="rule.html"
          />
          <!-- eslint-enable vue/no-v-html -->
          <p
            v-else
            class="text-muted"
          >
            {{ t('grammar.lesson.noRule') }}
          </p>
        </section>

        <section
          v-if="topic.mistakes"
          id="mistakes"
          class="scroll-mt-4 rounded-[var(--card-radius)] ring-1 ring-amber-300 dark:ring-amber-700/60 bg-amber-50 dark:bg-amber-950/25 p-5 sm:p-6 flex flex-col gap-3"
        >
          <h2 class="font-extrabold text-lg text-amber-900 dark:text-amber-200 flex items-center gap-2">
            <UIcon
              name="i-lucide-triangle-alert"
              class="size-5"
            />
            {{ t('grammar.lesson.mistakes') }}
          </h2>
          <!-- eslint-disable vue/no-v-html -->
          <div
            class="lesson-prose lesson-prose--mistakes"
            v-html="mistakesHtml"
          />
          <!-- eslint-enable vue/no-v-html -->
        </section>

        <section
          id="practice"
          class="scroll-mt-4 flex flex-col gap-4"
        >
          <div class="flex flex-col gap-1">
            <h2 class="lesson-h2">
              {{ t('grammar.lesson.practice') }}
            </h2>
            <p class="text-muted">
              {{ playableGames.length ? t('grammar.lesson.practiceIntro') : t('grammar.lesson.noGames') }}
            </p>
          </div>

          <div
            v-if="playing"
            class="rounded-[var(--card-radius)] p-2 sm:p-5"
            :class="immersive && 'min-h-96'"
            :style="{ background: canvas }"
          >
            <!-- One player whether in the page or over the whole screen, so turning it never loses the round. -->
            <Teleport
              to="body"
              :disabled="!immersive"
            >
              <div
                ref="stage"
                :class="immersive ? 'grammar-stage fixed inset-0 z-50 flex overflow-y-auto overscroll-contain outline-none' : 'contents'"
                :style="immersive ? { background: canvas } : undefined"
                :role="immersive ? 'dialog' : undefined"
                :aria-modal="immersive ? 'true' : undefined"
                :aria-label="immersive ? playing.title : undefined"
                :tabindex="immersive ? -1 : undefined"
                data-testid="grammar-stage"
              >
                <div :class="immersive ? 'm-auto w-full max-w-4xl px-3 py-4 sm:p-8 pb-safe' : 'contents'">
                  <div
                    class="rounded-xl bg-default/95 backdrop-blur-sm p-3 sm:p-5 shadow-lg"
                    :class="immersive && 'sm:p-8 shadow-2xl'"
                  >
                    <GrammarGamePlayer
                      :slug="topic.slug"
                      :game-id="playing.gameId"
                      :title="playing.title"
                      :questions="playing.questions"
                      :signed-in="topic.signedIn"
                      :immersive="immersive"
                      @finished="onFinished"
                      @exit="exitGame"
                      @immersive="setImmersive"
                    />
                  </div>
                </div>
              </div>
            </Teleport>
          </div>

          <ol
            v-else-if="playableGames.length"
            class="flex flex-col divide-y divide-default rounded-[var(--card-radius)] ring-1 ring-default overflow-hidden"
          >
            <li
              v-for="(g, i) in playableGames"
              :key="g.id"
            >
              <button
                type="button"
                class="group w-full flex items-center gap-4 p-3.5 sm:p-4 text-start hover:bg-elevated/50 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                data-testid="grammar-game-card"
                @click="startGame(g)"
              >
                <span class="grid place-items-center size-10 rounded-lg bg-primary/10 text-primary shrink-0 font-black tabular-nums group-hover:bg-primary group-hover:text-inverted transition-colors">
                  {{ i + 1 }}
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block font-extrabold text-highlighted">{{ g.title }}</span>
                  <span class="flex items-center gap-1.5 text-xs text-muted">
                    <UIcon
                      :name="grammarGameIcon(g.type)"
                      class="size-3.5"
                    />{{ t('grammar.questionCount', { n: g.questions.length }, g.questions.length) }}
                  </span>
                </span>
                <UBadge
                  v-if="bestOf(g.id) !== null"
                  :label="`${bestOf(g.id)}%`"
                  :color="(bestOf(g.id) ?? 0) >= 80 ? 'success' : 'warning'"
                  variant="soft"
                />
                <span class="text-sm font-bold text-primary inline-flex items-center gap-1">
                  {{ bestOf(g.id) !== null ? t('grammar.playAgain') : t('grammar.playNow') }}
                  <UIcon
                    name="i-lucide-arrow-right"
                    class="size-4 group-hover:translate-x-0.5 transition-transform"
                  />
                </span>
              </button>
            </li>
            <li v-if="playableGames.length >= 2">
              <button
                type="button"
                class="group w-full flex items-center gap-4 p-3.5 sm:p-4 text-start bg-primary/5 hover:bg-primary/10 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                data-testid="grammar-mixed-practice"
                @click="startMixedPractice"
              >
                <span class="grid place-items-center size-10 rounded-lg bg-primary text-inverted shrink-0">
                  <UIcon
                    name="i-lucide-shuffle"
                    class="size-5"
                  />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block font-extrabold text-highlighted">{{ t('grammar.mixedPractice') }}</span>
                  <span class="block text-xs text-muted">{{ t('grammar.mixedPracticeDesc', { n: Math.min(GRAMMAR_PRACTICE_SIZE, totalQuestions) }) }}</span>
                </span>
                <UBadge
                  v-if="bestOf('practice') !== null"
                  :label="`${bestOf('practice')}%`"
                  color="primary"
                  variant="soft"
                />
                <span class="text-sm font-bold text-primary inline-flex items-center gap-1">
                  {{ t('grammar.playNow') }}
                  <UIcon
                    name="i-lucide-arrow-right"
                    class="size-4 group-hover:translate-x-0.5 transition-transform"
                  />
                </span>
              </button>
            </li>
          </ol>
        </section>

        <section
          v-if="more.length"
          class="flex flex-col gap-4 pt-2 border-t border-default"
        >
          <h2 class="lesson-h2 pt-6">
            {{ t('grammar.lesson.more', { level: topic.level }) }}
          </h2>
          <div class="grid sm:grid-cols-2 gap-3">
            <NuxtLink
              v-for="tp in more"
              :key="tp.id"
              :to="`/grammar/${tp.slug}`"
              class="group flex gap-3 rounded-[var(--card-radius)] ring-1 ring-default p-3 hover:ring-accented hover:bg-elevated/40 transition focus-visible:outline-2 focus-visible:outline-primary"
            >
              <div
                class="size-14 shrink-0 rounded-lg overflow-hidden"
                :style="tp.coverUrl ? undefined : { background: swatch(tp.theme) }"
              >
                <img
                  v-if="tp.coverUrl"
                  :src="tp.coverUrl"
                  alt=""
                  loading="lazy"
                  class="size-full object-cover"
                >
              </div>
              <div class="min-w-0">
                <h3 class="font-extrabold text-highlighted group-hover:text-primary transition-colors leading-snug line-clamp-2">
                  {{ tp.title }}
                </h3>
                <p class="text-xs text-muted line-clamp-1">
                  {{ tp.description || t('grammar.gameCount', { n: tp.itemCount }, tp.itemCount) }}
                </p>
              </div>
            </NuxtLink>
          </div>
        </section>
      </article>

      <aside class="hidden lg:flex flex-col gap-6 sticky top-0">
        <div class="rounded-[var(--card-radius)] ring-1 ring-default p-4 flex flex-col gap-3">
          <p class="text-xs font-bold uppercase tracking-wide text-muted">
            {{ t('grammar.lesson.yourProgress') }}
          </p>
          <div class="flex items-center gap-1">
            <UIcon
              v-for="s in 3"
              :key="s"
              name="i-lucide-star"
              class="size-6"
              :class="s <= stars ? 'text-amber-400' : 'text-muted/30'"
            />
          </div>
          <p
            class="text-sm font-bold"
            :class="status.class"
          >
            {{ status.label }}
          </p>
          <UButton
            v-if="playableGames.length"
            :label="t('grammar.lesson.startPractice')"
            icon="i-lucide-play"
            block
            @click="startPractice"
          />
          <UButton
            :label="t('grammar.lesson.worksheet')"
            icon="i-lucide-file-down"
            color="neutral"
            variant="ghost"
            size="sm"
            block
            :loading="downloadingPdf"
            @click="downloadPdf"
          />
        </div>

        <nav
          :aria-label="t('grammar.lesson.onThisPage')"
          class="flex flex-col gap-2"
        >
          <p class="text-xs font-bold uppercase tracking-wide text-muted">
            {{ t('grammar.lesson.onThisPage') }}
          </p>
          <ul class="flex flex-col border-s border-default">
            <template
              v-for="o in outline"
              :key="o.id"
            >
              <li>
                <button
                  type="button"
                  class="toc-link ps-3 font-semibold"
                  :class="active === o.id ? 'toc-link--on' : ''"
                  :aria-current="active === o.id ? 'location' : undefined"
                  @click="go(o.id)"
                >
                  {{ o.label }}
                </button>
              </li>
              <li
                v-for="c in o.children"
                :key="c.id"
              >
                <button
                  type="button"
                  class="toc-link ps-6"
                  :class="active === c.id ? 'toc-link--on' : ''"
                  :aria-current="active === c.id ? 'location' : undefined"
                  @click="go(c.id)"
                >
                  {{ c.label }}
                </button>
              </li>
            </template>
          </ul>
        </nav>
      </aside>
    </div>
  </AppPage>
</template>

<style scoped>
.lesson-h2 {
  font-size: 1.5rem;
  line-height: 1.25;
  font-weight: 900;
  letter-spacing: -0.01em;
  color: var(--ui-text-highlighted);
}

.toc-link {
  display: block;
  width: 100%;
  text-align: start;
  margin-inline-start: -1px;
  padding-block: 0.3rem;
  padding-inline-end: 0.25rem;
  border-inline-start: 2px solid transparent;
  font-size: 0.8125rem;
  line-height: 1.35;
  color: var(--ui-text-muted);
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s;
}
.toc-link:hover { color: var(--ui-text-highlighted); }
.toc-link:focus-visible { outline: 2px solid var(--ui-primary); outline-offset: 2px; border-radius: 4px; }
.toc-link--on { color: var(--ui-primary); border-inline-start-color: var(--ui-primary); }

/* The rule and the mistakes are teacher/AI HTML: paragraphs, h3, lists of examples, a form table. */
.lesson-prose {
  font-size: 1.0625rem;
  line-height: 1.75;
  color: var(--ui-text);
  overflow-wrap: anywhere;
}
.lesson-prose :deep(> * + *) { margin-top: 1rem; }
.lesson-prose :deep(h2),
.lesson-prose :deep(h3),
.lesson-prose :deep(h4) {
  scroll-margin-top: 1rem;
  color: var(--ui-text-highlighted);
  font-weight: 800;
  line-height: 1.3;
  margin-top: 2rem;
}
.lesson-prose :deep(h2) { font-size: 1.3rem; }
.lesson-prose :deep(h3) { font-size: 1.15rem; }
.lesson-prose :deep(h4) { font-size: 1rem; }
.lesson-prose :deep(> :first-child) { margin-top: 0; }
.lesson-prose :deep(strong) {
  color: var(--ui-text-highlighted);
  font-weight: 800;
  background: linear-gradient(transparent 60%, color-mix(in oklab, var(--ui-primary) 22%, transparent) 60%);
  padding-inline: 0.1em;
}
.lesson-prose :deep(em) { color: var(--ui-text-toned); }
.lesson-prose :deep(a) { color: var(--ui-primary); text-decoration: underline; text-underline-offset: 3px; }
.lesson-prose :deep(ul),
.lesson-prose :deep(ol) { display: flex; flex-direction: column; gap: 0.5rem; padding-inline-start: 0; list-style: none; }
.lesson-prose :deep(ol) { counter-reset: li; }
.lesson-prose :deep(li) { position: relative; padding-inline-start: 1.5rem; }
.lesson-prose :deep(ul > li)::before {
  content: '';
  position: absolute;
  inset-inline-start: 0.35rem;
  top: 0.7em;
  width: 0.4rem;
  height: 0.4rem;
  border-radius: 999px;
  background: var(--ui-primary);
}
.lesson-prose :deep(ol > li) { counter-increment: li; }
.lesson-prose :deep(ol > li)::before {
  content: counter(li) '.';
  position: absolute;
  inset-inline-start: 0;
  font-weight: 800;
  color: var(--ui-primary);
}
.lesson-prose :deep(blockquote) {
  border: 1px solid color-mix(in oklab, var(--ui-primary) 25%, transparent);
  background: color-mix(in oklab, var(--ui-primary) 7%, var(--ui-bg));
  border-radius: 0.75rem;
  padding: 0.85rem 1.1rem;
}
.lesson-prose :deep(.lesson-table-wrap) {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--ui-border);
  border-radius: 0.75rem;
  background: var(--ui-bg);
}
.lesson-prose :deep(table) {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.95rem;
  line-height: 1.5;
}
.lesson-prose :deep(th),
.lesson-prose :deep(td) {
  border-bottom: 1px solid var(--ui-border);
  border-inline-end: 1px solid var(--ui-border);
  padding: 0.65rem 0.9rem;
  text-align: start;
  vertical-align: top;
}
.lesson-prose :deep(th:last-child),
.lesson-prose :deep(td:last-child) {
  border-inline-end: 0;
}
.lesson-prose :deep(tr:last-child > td),
.lesson-prose :deep(tr:last-child > th) {
  border-bottom: 0;
}
.lesson-prose :deep(th) {
  background: var(--ui-bg-elevated);
  color: var(--ui-text-highlighted);
  font-weight: 800;
  white-space: nowrap;
}
.lesson-prose :deep(td p),
.lesson-prose :deep(th p) {
  margin: 0;
}

.lesson-prose--mistakes { font-size: 1rem; }
.lesson-prose--mistakes :deep(strong) { background: none; padding: 0; }
.lesson-prose--mistakes :deep(ul) { gap: 0.75rem; }
.lesson-prose--mistakes :deep(li) { padding-inline-start: 0; }
.lesson-prose--mistakes :deep(ul > li)::before { display: none; }
.lesson-prose--mistakes :deep(.m-bad) {
  color: var(--ui-error);
  text-decoration: line-through;
  text-decoration-thickness: 1.5px;
  text-decoration-color: color-mix(in oklab, var(--ui-error) 60%, transparent);
}
.lesson-prose--mistakes :deep(.m-bad)::before { content: '✗ '; text-decoration: none; display: inline-block; margin-inline-end: 0.15em; }
.lesson-prose--mistakes :deep(.m-good) { color: var(--ui-success); font-weight: 800; }
.lesson-prose--mistakes :deep(.m-good)::before { content: '✓ '; }
.lesson-prose--mistakes :deep(.m-arrow) { color: var(--ui-text-dimmed); }
</style>
