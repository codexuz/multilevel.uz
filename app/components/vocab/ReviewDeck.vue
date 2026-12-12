<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import type { VocabCard } from '~/utils/vocab'

/**
 * A deck's words one at a time, everything about each word on one card (pages/discover/vocab/[id]/
 * play.vue, Flashcards): the word with its sound, part of speech and IPA, what it means in the
 * learner's language, the definition, the example and the picture. A strip of the words runs along
 * the top. Autoplay reads each word aloud (unless muted) and moves on after a set number of seconds;
 * the arrows, the strip and ←/→ move by hand, Space starts and stops Autoplay. "Still learning" and
 * "I know it" mark a word and move on; the marks count for homework when the round ends.
 */
const props = defineProps<{
  title: string
  cards: VocabCard[]
  modeMenu: DropdownMenuItem[][]
  modeLabel: string
  closeTo: string
  /** Where the breadcrumb leads back to (Discover unless given). */
  crumb?: { label: string, to: string }
}>()
const muted = defineModel<boolean>('muted', { default: false })
const emit = defineEmits<{ rate: [cardId: string, known: boolean], done: [] }>()
const { t, locale } = useI18n()

const index = ref(0)
/** Which way the last move went: the next card comes in from that side. */
const direction = ref<1 | -1>(1)
const card = computed(() => props.cards[index.value] ?? null)
const total = computed(() => props.cards.length)
const marks = ref<Record<string, boolean>>({})

// ---- the meaning in the learner's language ----
type MeaningLang = 'uz' | 'ru' | 'en'
const LANG_STORE = 'review-meaning-lang'
const lang = ref<MeaningLang>(locale.value === 'ru' ? 'ru' : locale.value === 'en' ? 'en' : 'uz')
const langItems = computed(() => [
  { label: 'O‘zbekcha', value: 'uz' },
  { label: 'Русский', value: 'ru' },
  { label: t('discover.reviewDefinitionOnly'), value: 'en' }
])
const translation = computed(() => {
  const c = card.value
  if (!c) return null
  const text = lang.value === 'uz' ? c.translationUz : lang.value === 'ru' ? c.translationRu : null
  return text?.trim() || null
})

/** The example with the word picked out in it. */
const exampleParts = computed<[string, string, string] | null>(() => {
  const c = card.value
  const ex = c?.example?.trim()
  if (!c || !ex) return null
  const at = ex.toLowerCase().indexOf(c.term.toLowerCase())
  return at < 0 ? [ex, '', ''] : [ex.slice(0, at), ex.slice(at, at + c.term.length), ex.slice(at + c.term.length)]
})

// ---- moving between words ----
function go(to: number) {
  if (to < 0 || to >= total.value || to === index.value) return
  direction.value = to > index.value ? 1 : -1
  index.value = to
}
function next() {
  if (index.value + 1 < total.value) go(index.value + 1)
  else finish()
}
function prev() {
  go(index.value - 1)
}
function finish() {
  playing.value = false
  emit('done')
}
function mark(known: boolean) {
  const c = card.value
  if (!c) return
  marks.value = { ...marks.value, [c.id]: known }
  emit('rate', c.id, known)
  next()
}

// ---- Autoplay: read the word, wait, move on ----
const SECONDS_STORE = 'review-autoplay-seconds'
const SECOND_CHOICES = [3, 5, 8, 12, 20]
const seconds = ref(5)
const playing = ref(false)
const elapsedMs = ref(0)
let ticker: ReturnType<typeof setInterval> | null = null
const TICK_MS = 100

function say(slow = false) {
  if (card.value) speakWord(card.value.term, { slow })
}
function togglePlay() {
  playing.value = !playing.value
}
watch(playing, (on) => {
  elapsedMs.value = 0
  if (ticker) clearInterval(ticker)
  ticker = null
  if (!on) return
  if (!muted.value) say()
  ticker = setInterval(() => {
    if (document.hidden) return
    elapsedMs.value += TICK_MS
    if (elapsedMs.value >= seconds.value * 1000) next()
  }, TICK_MS)
})
watch(index, () => {
  elapsedMs.value = 0
  if (playing.value && !muted.value) say()
})
watch(seconds, (s) => {
  try { localStorage.setItem(SECONDS_STORE, String(s)) } catch {}
})
watch(lang, (l) => {
  try { localStorage.setItem(LANG_STORE, l) } catch {}
})
/** How far the wait on this word has gone (0..1), for the ring round the Autoplay button. */
const waitShare = computed(() => (playing.value ? Math.min(1, elapsedMs.value / (seconds.value * 1000)) : 0))
const RING = 2 * Math.PI * 21

// ---- the strip of words follows the card ----
const strip = ref<HTMLElement | null>(null)
watch(index, async (i) => {
  await nextTick()
  const chip = strip.value?.querySelector<HTMLElement>(`[data-index="${i}"]`)
  chip?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
})

function onKey(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null
  if (el?.closest('input, textarea, select, [role="listbox"], [contenteditable="true"]')) return
  if (e.key === 'ArrowRight') {
    e.preventDefault()
    next()
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault()
    prev()
  } else if (e.key === ' ' && !el?.closest('button, a')) {
    e.preventDefault()
    togglePlay()
  }
}

onMounted(() => {
  try {
    const s = Number(localStorage.getItem(SECONDS_STORE))
    if (s >= 2 && s <= 60) seconds.value = s
    const l = localStorage.getItem(LANG_STORE)
    if (l === 'uz' || l === 'ru' || l === 'en') lang.value = l
  } catch {}
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  if (ticker) clearInterval(ticker)
  window.removeEventListener('keydown', onKey)
})
</script>

<template>
  <div
    class="min-h-dvh flex flex-col bg-default text-default"
    data-testid="review-deck"
  >
    <!-- Top bar: mode, where we are, progress, sound, Autoplay, close -->
    <header class="sticky top-0 z-20 bg-default/95 backdrop-blur border-b border-default">
      <div class="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
        <UDropdownMenu :items="modeMenu">
          <UButton
            :label="modeLabel"
            icon="i-lucide-layers"
            trailing-icon="i-lucide-chevron-down"
            color="neutral"
            variant="ghost"
          />
        </UDropdownMenu>
        <nav
          :aria-label="t('discover.nav')"
          class="hidden md:flex items-center gap-1.5 text-sm min-w-0"
        >
          <NuxtLink
            :to="crumb?.to ?? '/discover'"
            class="text-primary hover:underline shrink-0"
          >{{ crumb?.label ?? t('discover.nav') }}</NuxtLink>
          <span class="text-dimmed">/</span>
          <span class="text-highlighted truncate max-w-56">{{ title }}</span>
        </nav>

        <div class="order-last md:order-none basis-full md:basis-auto flex-1 flex items-center gap-3 min-w-0">
          <UProgress
            :model-value="index + 1"
            :max="total"
            size="sm"
            class="flex-1"
            :aria-label="t('discover.reviewProgress', { n: index + 1, total })"
          />
          <span class="text-sm font-bold text-primary tabular-nums shrink-0">{{ index + 1 }} / {{ total }}</span>
        </div>

        <div class="flex items-center gap-1 ms-auto">
          <UButton
            :icon="muted ? 'i-lucide-volume-x' : 'i-lucide-volume-2'"
            color="neutral"
            variant="ghost"
            :aria-label="muted ? t('discover.reviewUnmute') : t('discover.reviewMute')"
            :aria-pressed="muted"
            @click="muted = !muted"
          />
          <!-- Autoplay, with how long it waits on each word -->
          <div class="relative size-11 grid place-items-center">
            <svg
              class="absolute inset-0 -rotate-90 pointer-events-none"
              viewBox="0 0 44 44"
              aria-hidden="true"
            >
              <circle
                cx="22"
                cy="22"
                r="21"
                fill="none"
                stroke-width="2"
                class="stroke-primary/15"
              />
              <circle
                v-if="playing"
                cx="22"
                cy="22"
                r="21"
                fill="none"
                stroke-width="2"
                stroke-linecap="round"
                class="stroke-primary transition-[stroke-dashoffset] duration-100 ease-linear"
                :stroke-dasharray="RING"
                :stroke-dashoffset="RING * (1 - waitShare)"
              />
            </svg>
            <UButton
              :icon="playing ? 'i-lucide-pause' : 'i-lucide-play'"
              color="primary"
              class="rounded-full size-9 justify-center"
              :aria-label="playing ? t('discover.reviewPause') : t('discover.reviewPlay')"
              :aria-pressed="playing"
              data-testid="review-autoplay"
              @click="togglePlay"
            />
          </div>
          <UPopover :content="{ align: 'end' }">
            <UButton
              icon="i-lucide-timer"
              :label="`${seconds}s`"
              color="neutral"
              variant="ghost"
              size="sm"
              :aria-label="t('discover.reviewAutoAdvance')"
              data-testid="review-seconds"
            />
            <template #content>
              <div class="p-3 w-64 flex flex-col gap-2.5">
                <p class="text-sm font-semibold text-highlighted">
                  {{ t('discover.reviewAutoAdvance') }}
                </p>
                <p class="text-xs text-muted">
                  {{ t('discover.reviewAutoAdvanceHelp') }}
                </p>
                <div class="flex flex-wrap gap-1.5">
                  <UButton
                    v-for="s in SECOND_CHOICES"
                    :key="s"
                    :label="`${s}s`"
                    size="xs"
                    :color="seconds === s ? 'primary' : 'neutral'"
                    :variant="seconds === s ? 'solid' : 'soft'"
                    :data-testid="`review-seconds-${s}`"
                    @click="seconds = s"
                  />
                </div>
                <UFormField :label="t('discover.reviewSecondsCustom')">
                  <UInputNumber
                    v-model="seconds"
                    :min="2"
                    :max="60"
                    size="sm"
                    class="w-full"
                  />
                </UFormField>
              </div>
            </template>
          </UPopover>
          <UButton
            icon="i-lucide-x"
            color="neutral"
            variant="ghost"
            :to="closeTo"
            :aria-label="t('common.close')"
          />
        </div>
      </div>

      <!-- The words, numbered; the one on the card is marked -->
      <div
        ref="strip"
        class="max-w-6xl mx-auto px-4 sm:px-6 pb-2.5 flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="list"
        :aria-label="t('discover.reviewWords')"
      >
        <button
          v-for="(c, i) in cards"
          :key="c.id"
          type="button"
          role="listitem"
          :data-index="i"
          :aria-current="i === index ? 'true' : undefined"
          class="shrink-0 rounded-full px-3.5 py-1.5 text-sm transition cursor-pointer whitespace-nowrap"
          :class="i === index
            ? 'bg-primary text-inverted font-bold shadow-sm'
            : marks[c.id] === true
              ? 'bg-success/10 text-success hover:bg-success/15'
              : marks[c.id] === false
                ? 'bg-warning/10 text-warning hover:bg-warning/15'
                : 'bg-elevated text-toned hover:bg-accented/60'"
          @click="go(i)"
        >
          {{ i + 1 }}- {{ c.term }}
        </button>
      </div>
    </header>

    <main
      v-if="card"
      class="relative flex-1 w-full max-w-6xl mx-auto px-4 sm:px-16 py-6 sm:py-10"
    >
      <!-- Side arrows (wide screens) -->
      <UButton
        icon="i-lucide-chevron-left"
        color="neutral"
        variant="soft"
        size="xl"
        class="hidden sm:inline-flex absolute start-0 top-1/2 -translate-y-1/2 rounded-full"
        :disabled="index === 0"
        :aria-label="t('discover.reviewPrev')"
        @click="prev"
      />
      <UButton
        icon="i-lucide-chevron-right"
        color="neutral"
        variant="soft"
        size="xl"
        class="hidden sm:inline-flex absolute end-0 top-1/2 -translate-y-1/2 rounded-full"
        :aria-label="index + 1 < total ? t('discover.reviewNext') : t('discover.reviewFinish')"
        data-testid="review-next"
        @click="next"
      />

      <Transition
        :name="direction > 0 ? 'review-next' : 'review-prev'"
        mode="out-in"
      >
        <article
          :key="card.id"
          class="grid gap-8 lg:gap-12"
          :class="card.imageUrl ? 'lg:grid-cols-[minmax(0,1fr)_20rem]' : ''"
          data-testid="review-card"
          :aria-label="card.term"
        >
          <div class="flex flex-col gap-5 min-w-0">
            <!-- The word and its sound -->
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 class="text-4xl sm:text-5xl font-black text-highlighted tracking-tight break-words">
                {{ card.term }}
              </h1>
              <UButton
                icon="i-lucide-volume-2"
                color="neutral"
                variant="ghost"
                size="lg"
                :aria-label="t('deckStudy.listen')"
                @click="say()"
              />
              <UButton
                icon="i-lucide-snail"
                color="neutral"
                variant="ghost"
                size="sm"
                :aria-label="t('discover.reviewSlow')"
                @click="say(true)"
              />
              <span
                v-if="card.partOfSpeech"
                class="text-sm font-semibold text-muted"
              >{{ card.partOfSpeech }}</span>
            </div>

            <div class="flex flex-wrap items-center gap-2.5">
              <span
                v-if="card.ipa"
                class="inline-flex items-center gap-2 rounded-xl bg-elevated px-3.5 py-2 font-mono text-base text-highlighted"
              >
                <UIcon
                  name="i-lucide-audio-lines"
                  class="size-4 text-muted"
                />{{ card.ipa }}
              </span>
              <USelect
                v-model="lang"
                :items="langItems"
                icon="i-lucide-languages"
                variant="soft"
                class="w-52"
                :aria-label="t('discover.reviewMeaningIn')"
                data-testid="review-lang"
              />
            </div>

            <!-- What it means -->
            <div class="flex flex-col gap-1.5">
              <p
                v-if="translation"
                class="text-2xl font-extrabold text-primary"
                data-testid="review-translation"
              >
                {{ translation }}
              </p>
              <p class="text-lg text-default leading-relaxed">
                {{ card.definition }}
              </p>
            </div>

            <!-- The example -->
            <section
              v-if="exampleParts"
              class="rounded-2xl bg-elevated/60 p-4 sm:p-5 flex flex-col gap-3"
            >
              <h2 class="text-sm font-semibold text-toned flex items-center gap-2">
                <UIcon
                  name="i-lucide-message-square-quote"
                  class="size-4"
                />{{ t('discover.reviewExamples') }}
              </h2>
              <p class="flex items-start gap-2.5 text-base leading-relaxed">
                <span class="mt-2.5 size-1.5 rounded-full bg-amber-500 shrink-0" />
                <span class="flex-1">{{ exampleParts[0] }}<strong class="text-highlighted">{{ exampleParts[1] }}</strong>{{ exampleParts[2] }}</span>
                <UButton
                  icon="i-lucide-circle-play"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  :aria-label="t('discover.reviewListenExample')"
                  @click="speakWord(card.example ?? '')"
                />
              </p>
            </section>

            <!-- Mark it, and on to the next -->
            <div class="flex flex-wrap items-center gap-2.5 pt-1">
              <UButton
                :label="t('discover.stillLearning')"
                icon="i-lucide-rotate-ccw"
                color="warning"
                :variant="marks[card.id] === false ? 'solid' : 'soft'"
                data-testid="review-still-learning"
                @click="mark(false)"
              />
              <UButton
                :label="t('discover.reviewKnowIt')"
                icon="i-lucide-check"
                color="success"
                :variant="marks[card.id] === true ? 'solid' : 'soft'"
                data-testid="review-know"
                @click="mark(true)"
              />
            </div>
          </div>

          <figure
            v-if="card.imageUrl"
            class="order-first lg:order-none"
          >
            <img
              :src="card.imageUrl"
              alt=""
              class="w-full max-h-64 lg:max-h-none aspect-[4/3] lg:aspect-square object-cover rounded-3xl bg-elevated"
            >
          </figure>
        </article>
      </Transition>

      <!-- Phones: the arrows under the card -->
      <div class="sm:hidden flex items-center justify-between gap-3 mt-8">
        <UButton
          :label="t('deckStudy.prev')"
          icon="i-lucide-arrow-left"
          color="neutral"
          variant="soft"
          :disabled="index === 0"
          @click="prev"
        />
        <UButton
          :label="index + 1 < total ? t('deckStudy.next') : t('discover.reviewFinish')"
          trailing-icon="i-lucide-arrow-right"
          color="primary"
          @click="next"
        />
      </div>
    </main>
  </div>
</template>

<style scoped>
.review-next-enter-active,
.review-next-leave-active,
.review-prev-enter-active,
.review-prev-leave-active {
  transition: opacity 180ms ease, transform 220ms cubic-bezier(0.2, 0.8, 0.3, 1);
}
.review-next-enter-from,
.review-prev-leave-to {
  opacity: 0;
  transform: translateX(28px);
}
.review-next-leave-to,
.review-prev-enter-from {
  opacity: 0;
  transform: translateX(-28px);
}
@media (prefers-reduced-motion: reduce) {
  .review-next-enter-from,
  .review-next-leave-to,
  .review-prev-enter-from,
  .review-prev-leave-to {
    transform: none;
  }
}
</style>
