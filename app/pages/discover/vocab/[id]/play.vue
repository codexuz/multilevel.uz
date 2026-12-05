<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import type { VocabCard } from '~/utils/vocab'

definePageMeta({ layout: 'game' })

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const { loggedIn } = useMe()
const id = computed(() => String(route.params.id ?? ''))

interface PublicDeck {
  id: string
  title: string
  description: string | null
  level: string | null
  theme: string
  backgroundUrl?: string | null
  author: string | null
  cards: VocabCard[]
}

const { data: deck, error } = await useFetch<PublicDeck>(() => `/api/discover/vocab/${id.value}`)
if (error.value) throw createError({ statusCode: 404, message: t('vocab.notFound'), fatal: true })

useSeoMeta({
  title: () => deck.value ? `${deck.value.title} · ${t('discover.nav')}` : t('discover.nav'),
  robots: 'noindex'
})

const mode = ref<'classic' | 'flashcards'>(route.query.mode === 'flashcards' ? 'flashcards' : 'classic')
watch(mode, (m) => {
  router.replace({ query: { ...route.query, mode: m } })
  resetSession()
})

const muted = ref(false)
const canvas = computed(() => canvasBackground(normalizeKahootTheme(deck.value?.theme), deck.value?.backgroundUrl))
/** Each card's answer this round, so a deck set as homework counts the cards played here. */
const answers = ref<{ cardId: string, correct: boolean }[]>([])

const modeMenu = computed<DropdownMenuItem[][]>(() => [[
  { label: t('discover.playSolo'), icon: 'i-lucide-play', onSelect: () => { mode.value = 'classic' } },
  { label: t('discover.flashcards'), icon: 'i-lucide-layers', onSelect: () => { mode.value = 'flashcards' } }
]])

// ---- Shared card helpers ----
const gameLocale = computed<'uz' | 'ru' | 'en'>(() => (locale.value === 'ru' ? 'ru' : locale.value === 'en' ? 'en' : 'uz'))
function meaningOf(c: VocabCard): string {
  if (gameLocale.value === 'uz' && c.translationUz?.trim()) return c.translationUz.trim()
  if (gameLocale.value === 'ru' && c.translationRu?.trim()) return c.translationRu.trim()
  return c.definition.trim()
}

// ---- Classic Solo Quiz State ----
interface SoloQuestion {
  card: VocabCard
  prompt: string
  subPrompt: string | null
  options: string[]
  correctIndex: number
}

const questions = ref<SoloQuestion[]>([])
const qIndex = ref(0)
const pickedIdx = ref<number | null>(null)
const score = ref(0)
const streak = ref(0)
const bestStreak = ref(0)
const correctCount = ref(0)
const finished = ref(false)
const xpEarned = ref(0)
const TIME_SEC = 15
const timeLeftMs = ref(TIME_SEC * 1000)
let timerId: ReturnType<typeof setInterval> | null = null

// ---- Flashcards State ----
const fcIndex = ref(0)
const fcFlipped = ref(false)
const fcKnown = ref(0)
const fcMissed = ref(0)

function buildClassicQuestions(): SoloQuestion[] {
  const cards = deck.value?.cards ?? []
  if (cards.length < 2) return []
  const shuffled = shuffleList(cards).slice(0, 15)
  return shuffled.map((c) => {
    const right = meaningOf(c)
    const seen = new Set<string>([right.toLowerCase()])
    const distractors: string[] = []
    for (const other of shuffleList(cards)) {
      if (other.id === c.id) continue
      const cand = meaningOf(other)
      if (!cand || seen.has(cand.toLowerCase())) continue
      seen.add(cand.toLowerCase())
      distractors.push(cand)
      if (distractors.length >= 3) break
    }
    const opts = shuffleList([right, ...distractors])
    return {
      card: c,
      prompt: c.term,
      subPrompt: [c.partOfSpeech, c.ipa].filter(Boolean).join(' · ') || null,
      options: opts,
      correctIndex: opts.indexOf(right)
    }
  })
}

function startTimer() {
  stopTimer()
  timeLeftMs.value = TIME_SEC * 1000
  timerId = setInterval(() => {
    if (pickedIdx.value !== null || finished.value || mode.value !== 'classic') return
    timeLeftMs.value = Math.max(0, timeLeftMs.value - 100)
    if (timeLeftMs.value <= 0) {
      pickOption(-1)
    }
  }, 100)
}

function stopTimer() {
  if (timerId) {
    clearInterval(timerId)
    timerId = null
  }
}

function resetSession() {
  stopTimer()
  finished.value = false
  xpEarned.value = 0
  answers.value = []
  // Classic
  questions.value = buildClassicQuestions()
  qIndex.value = 0
  pickedIdx.value = null
  score.value = 0
  streak.value = 0
  bestStreak.value = 0
  correctCount.value = 0
  // Flashcards
  fcIndex.value = 0
  fcFlipped.value = false
  fcKnown.value = 0
  fcMissed.value = 0

  if (mode.value === 'classic' && questions.value.length) startTimer()
}

const currentQ = computed(() => questions.value[qIndex.value] ?? null)
const currentFc = computed(() => deck.value?.cards[fcIndex.value] ?? null)

function pickOption(idx: number) {
  if (!currentQ.value || pickedIdx.value !== null) return
  stopTimer()
  pickedIdx.value = idx
  const ok = idx === currentQ.value.correctIndex
  answers.value.push({ cardId: currentQ.value.card.id, correct: ok })
  if (ok) {
    correctCount.value++
    streak.value++
    bestStreak.value = Math.max(bestStreak.value, streak.value)
    const speedRatio = timeLeftMs.value / (TIME_SEC * 1000)
    score.value += Math.round(500 + 500 * speedRatio) + Math.min(4, streak.value - 1) * 100
    playLiveSound('correct', muted.value)
  } else {
    streak.value = 0
    playLiveSound('wrong', muted.value)
  }
}

async function nextQuestion() {
  if (qIndex.value + 1 < questions.value.length) {
    qIndex.value++
    pickedIdx.value = null
    startTimer()
  } else {
    await completeRound(correctCount.value, questions.value.length)
  }
}

async function rateFlashcard(known: boolean) {
  if (currentFc.value) answers.value.push({ cardId: currentFc.value.id, correct: known })
  if (known) {
    fcKnown.value++
    playLiveSound('correct', muted.value)
  } else {
    fcMissed.value++
    playLiveSound('wrong', muted.value)
  }
  const total = deck.value?.cards.length ?? 0
  if (fcIndex.value + 1 < total) {
    fcIndex.value++
    fcFlipped.value = false
  } else {
    await completeRound(fcKnown.value, total)
  }
}

async function completeRound(correct: number, total: number) {
  stopTimer()
  finished.value = true
  playLiveSound('podium', muted.value)
  try {
    const res = await $fetch<{ xp: number }>(`/api/discover/vocab/${id.value}/play`, {
      method: 'POST',
      body: { correct, total, answers: answers.value }
    })
    xpEarned.value = res.xp
  } catch {}
}

onMounted(() => resetSession())
onBeforeUnmount(() => stopTimer())
</script>

<template>
  <div
    v-if="deck"
    class="min-h-dvh flex flex-col text-white relative overflow-hidden"
    :style="{ background: canvas }"
  >
    <!-- Top Kahoot chrome: Segmented progress + Mode switcher pill -->
    <header class="px-4 sm:px-6 pt-4 pb-2 flex items-center justify-between gap-4 z-10">
      <NuxtLink
        to="/discover"
        class="font-black text-lg tracking-tight text-white/95 hover:text-white shrink-0"
      >
        Mockmee
      </NuxtLink>

      <!-- Segmented question progress bars (Classic mode) -->
      <div
        v-if="mode === 'classic' && questions.length && !finished"
        class="hidden sm:flex items-center gap-1.5 flex-1 max-w-2xl"
      >
        <span
          v-for="(_, i) in questions"
          :key="i"
          class="h-1.5 flex-1 rounded-full transition-all"
          :class="i < qIndex ? 'bg-white' : i === qIndex ? 'bg-white/90 scale-y-125' : 'bg-white/25'"
        />
      </div>

      <!-- Dark glass Kahoot top-right pill -->
      <div class="flex items-center gap-1 rounded-xl bg-black/45 backdrop-blur-md px-2 py-1 border border-white/15 shrink-0">
        <UDropdownMenu :items="modeMenu">
          <UButton
            :label="mode === 'classic' ? t('discover.modeClassicShort') : t('discover.flashcards')"
            :icon="mode === 'classic' ? 'i-lucide-play' : 'i-lucide-layers'"
            trailing-icon="i-lucide-chevron-down"
            color="neutral"
            variant="ghost"
            size="xs"
            class="text-white hover:bg-white/15"
          />
        </UDropdownMenu>
        <span class="w-px h-4 bg-white/20" />
        <UButton
          :icon="muted ? 'i-lucide-volume-x' : 'i-lucide-volume-2'"
          color="neutral"
          variant="ghost"
          size="xs"
          class="text-white hover:bg-white/15"
          @click="muted = !muted"
        />
        <UButton
          icon="i-lucide-x"
          color="neutral"
          variant="ghost"
          size="xs"
          class="text-white hover:bg-white/15"
          to="/discover"
        />
      </div>
    </header>

    <!-- FINISHED CELEBRATION SCREEN -->
    <main
      v-if="finished"
      class="flex-1 flex items-center justify-center p-4 z-10"
    >
      <div class="w-full max-w-md rounded-3xl bg-white text-slate-900 p-6 sm:p-8 shadow-2xl text-center flex flex-col items-center gap-5">
        <span class="text-5xl">🏆</span>
        <div>
          <h1 class="text-2xl sm:text-3xl font-black">
            {{ deck.title }}
          </h1>
          <p class="text-sm text-slate-500 mt-1">
            {{ mode === 'classic'
              ? `${correctCount} / ${questions.length} ${t('vocabLive.correct')}`
              : `${fcKnown} / ${deck.cards.length} ${t('discover.gotIt')}` }}
          </p>
        </div>

        <div class="grid grid-cols-2 gap-3 w-full">
          <div class="rounded-2xl bg-slate-100 p-3.5">
            <p class="text-xs text-slate-500">
              {{ mode === 'classic' ? t('vocabLive.score') : t('discover.gotIt') }}
            </p>
            <p class="font-mono text-2xl font-black text-indigo-600">
              {{ mode === 'classic' ? score : fcKnown }}
            </p>
          </div>
          <div class="rounded-2xl bg-slate-100 p-3.5">
            <p class="text-xs text-slate-500">
              {{ mode === 'classic' ? t('vocabLive.bestStreak') : t('discover.stillLearning') }}
            </p>
            <p class="font-mono text-2xl font-black text-amber-500">
              {{ mode === 'classic' ? `🔥${bestStreak}` : fcMissed }}
            </p>
          </div>
        </div>

        <UBadge
          v-if="xpEarned > 0"
          :label="`+${xpEarned} XP`"
          icon="i-lucide-sparkles"
          color="success"
          variant="soft"
          size="lg"
        />
        <p
          v-else-if="!loggedIn"
          class="text-xs text-slate-500"
        >
          {{ t('discover.guestXpHint') }}
        </p>

        <div class="flex flex-col sm:flex-row gap-2.5 w-full">
          <UButton
            :label="t('vocabLive.playAgain')"
            icon="i-lucide-rotate-ccw"
            color="primary"
            size="lg"
            block
            @click="resetSession"
          />
          <UButton
            :label="mode === 'classic' ? t('discover.flashcards') : t('discover.playSolo')"
            color="neutral"
            variant="outline"
            size="lg"
            block
            @click="mode = mode === 'classic' ? 'flashcards' : 'classic'"
          />
        </div>
      </div>
    </main>

    <!-- CLASSIC SOLO QUIZ MODE (matches Kahoot gameMode=normal) -->
    <main
      v-else-if="mode === 'classic' && currentQ"
      class="flex-1 flex flex-col items-center justify-center p-4 sm:p-6 z-10"
    >
      <div class="w-full max-w-4xl rounded-3xl bg-white/12 backdrop-blur-md border border-white/20 p-4 sm:p-7 flex flex-col gap-5 shadow-2xl">
        <!-- Score & streak row -->
        <div class="flex items-center justify-between text-xs sm:text-sm font-bold text-white/90">
          <span>{{ qIndex + 1 }} / {{ questions.length }}</span>
          <div class="flex items-center gap-3">
            <span
              v-if="streak >= 2"
              class="px-2.5 py-0.5 rounded-full bg-amber-400 text-amber-950 font-black"
            >🔥 {{ streak }}</span>
            <span class="font-mono font-black px-2.5 py-0.5 rounded-full bg-black/35">{{ score }} pts</span>
          </div>
        </div>

        <!-- Centered white Kahoot prompt banner -->
        <div class="rounded-2xl bg-white/95 text-slate-900 px-6 py-7 sm:py-9 text-center shadow-lg flex flex-col items-center gap-2">
          <img
            v-if="currentQ.card.imageUrl"
            :src="currentQ.card.imageUrl"
            alt=""
            class="h-32 sm:h-40 max-w-full rounded-xl object-cover mb-1"
          >
          <div class="flex items-center gap-2">
            <h1 class="text-2xl sm:text-4xl font-black tracking-tight">
              {{ currentQ.prompt }}
            </h1>
            <UButton
              icon="i-lucide-volume-2"
              color="neutral"
              variant="ghost"
              size="sm"
              @click="speakWord(currentQ.card.term)"
            />
          </div>
          <p
            v-if="currentQ.subPrompt"
            class="text-sm text-slate-500 font-medium"
          >
            {{ currentQ.subPrompt }}
          </p>
        </div>

        <!-- 2x2 Kahoot Colored Shape Answer Tiles -->
        <div class="grid sm:grid-cols-2 gap-3">
          <button
            v-for="(opt, idx) in currentQ.options"
            :key="idx"
            type="button"
            :disabled="pickedIdx !== null"
            class="rounded-xl p-4 sm:p-5 text-start flex items-center gap-3.5 shadow-md transition cursor-pointer min-h-18"
            :class="[
              KAHOOT_TILES[idx % 4]!.bg,
              pickedIdx === null ? KAHOOT_TILES[idx % 4]!.hover : '',
              pickedIdx !== null && idx !== currentQ.correctIndex ? 'opacity-35 scale-[0.98]' : '',
              pickedIdx !== null && idx === currentQ.correctIndex ? 'ring-4 ring-white scale-[1.01]' : ''
            ]"
            data-testid="solo-answer-tile"
            @click="pickOption(idx)"
          >
            <span class="grid place-items-center size-9 rounded-lg bg-black/20 shrink-0">
              <GameTileShape
                :index="idx"
                class="size-5"
              />
            </span>
            <span class="text-base sm:text-xl font-extrabold leading-snug flex-1">
              {{ opt }}
            </span>
            <UIcon
              v-if="pickedIdx !== null && idx === currentQ.correctIndex"
              name="i-lucide-check-circle-2"
              class="size-7 shrink-0"
            />
          </button>
        </div>

        <!-- Bottom timer bar OR Continue button after answering -->
        <div
          v-if="pickedIdx === null"
          class="flex items-center gap-2.5"
        >
          <div class="flex-1 h-2.5 rounded-full bg-black/35 overflow-hidden">
            <div
              class="h-full rounded-full transition-all duration-100"
              :class="timeLeftMs <= 4000 ? 'bg-rose-400' : 'bg-emerald-400'"
              :style="{ width: `${(timeLeftMs / (TIME_SEC * 1000)) * 100}%` }"
            />
          </div>
          <span class="font-mono text-xs font-black w-7 text-end">
            {{ Math.ceil(timeLeftMs / 1000) }}
          </span>
        </div>

        <div
          v-else
          class="flex items-center justify-between gap-3 pt-1"
        >
          <p class="text-sm font-extrabold">
            {{ pickedIdx === currentQ.correctIndex ? `✓ ${t('vocabLive.correct')}` : `✗ ${currentQ.options[currentQ.correctIndex]}` }}
          </p>
          <UButton
            :label="qIndex + 1 < questions.length ? t('vocabLive.nextQuestion') : t('vocabLive.showPodium')"
            icon="i-lucide-arrow-right"
            trailing
            color="neutral"
            variant="solid"
            size="lg"
            class="bg-white text-slate-900 hover:bg-white/90 font-black"
            data-testid="solo-next-btn"
            @click="nextQuestion"
          />
        </div>
      </div>
    </main>

    <!-- FLASHCARDS MODE (matches Kahoot gameMode=flashcards) -->
    <template v-else-if="mode === 'flashcards' && currentFc">
      <main class="flex-1 flex flex-col items-center justify-center p-4 gap-5 z-10">
        <!-- Stacked white flip card -->
        <div class="relative w-full max-w-lg">
          <div class="absolute -top-2.5 inset-x-6 h-4 rounded-t-2xl bg-white/30 pointer-events-none" />
          <GameFlipCard
            :key="currentFc.id"
            v-slot="{ side }"
            :flipped="fcFlipped"
          >
            <div
              class="relative rounded-2xl bg-white text-slate-900 shadow-2xl p-6 sm:p-8 min-h-72 flex flex-col items-center justify-between text-center cursor-pointer select-none"
              role="button"
              tabindex="0"
              :aria-pressed="side"
              :aria-label="t('discover.tapToFlip')"
              data-testid="solo-flashcard"
              @click="fcFlipped = !fcFlipped"
              @keydown.enter.self.prevent="fcFlipped = !fcFlipped"
              @keydown.space.self.prevent="fcFlipped = !fcFlipped"
            >
              <div class="w-full flex items-center justify-between text-xs text-slate-400 font-bold">
                <span>{{ side ? t('discover.backSide') : t('discover.frontSide') }}</span>
                <UButton
                  icon="i-lucide-volume-2"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  @click.stop="speakWord(currentFc.term)"
                />
              </div>

              <div class="py-6 flex flex-col items-center gap-2">
                <template v-if="!side">
                  <img
                    v-if="currentFc.imageUrl"
                    :src="currentFc.imageUrl"
                    alt=""
                    class="h-32 sm:h-40 max-w-full rounded-xl object-cover mb-2"
                  >
                  <h2 class="text-3xl sm:text-4xl font-black tracking-tight text-slate-900">
                    {{ currentFc.term }}
                  </h2>
                  <p
                    v-if="currentFc.partOfSpeech || currentFc.ipa"
                    class="text-sm text-slate-500"
                  >
                    {{ [currentFc.partOfSpeech, currentFc.ipa].filter(Boolean).join(' · ') }}
                  </p>
                </template>
                <template v-else>
                  <p class="text-2xl sm:text-3xl font-black text-indigo-600">
                    {{ meaningOf(currentFc) }}
                  </p>
                  <p
                    v-if="currentFc.definition && currentFc.definition !== meaningOf(currentFc)"
                    class="text-sm text-slate-600 max-w-md mt-1"
                  >
                    {{ currentFc.definition }}
                  </p>
                  <p
                    v-if="currentFc.example"
                    class="text-xs text-slate-400 italic mt-2 max-w-md"
                  >
                    “{{ currentFc.example }}”
                  </p>
                </template>
              </div>

              <span class="inline-flex items-center gap-1.5 text-xs font-bold text-slate-400">
                <UIcon
                  name="i-lucide-arrow-left-right"
                  class="size-4"
                />
                {{ t('discover.tapToFlip') }}
              </span>
            </div>
          </GameFlipCard>
        </div>

        <!-- Centered ✗ and ✓ tactile rating buttons -->
        <div class="flex items-center gap-3">
          <button
            type="button"
            class="h-12 w-18 rounded-xl bg-white text-rose-600 hover:bg-rose-50 shadow-lg grid place-items-center transition active:scale-95 cursor-pointer"
            :aria-label="t('discover.stillLearning')"
            @click="rateFlashcard(false)"
          >
            <UIcon
              name="i-lucide-x"
              class="size-6"
            />
          </button>
          <button
            type="button"
            class="h-12 w-18 rounded-xl bg-white text-emerald-600 hover:bg-emerald-50 shadow-lg grid place-items-center transition active:scale-95 cursor-pointer"
            :aria-label="t('discover.gotIt')"
            @click="rateFlashcard(true)"
          >
            <UIcon
              name="i-lucide-check"
              class="size-6"
            />
          </button>
        </div>
      </main>

      <!-- Bottom Kahoot Flashcards progress strip -->
      <footer class="bg-white text-slate-800 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 shadow-inner z-10">
        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-black text-rose-600">
          <UIcon
            name="i-lucide-x"
            class="size-3.5"
          />
          {{ fcMissed }}
        </span>
        <div class="flex items-center gap-3 flex-1 max-w-sm">
          <span class="font-mono text-xs font-black text-slate-600 shrink-0">
            {{ fcIndex }}/{{ deck.cards.length }}
          </span>
          <div class="flex-1 h-2 rounded-full bg-slate-200 overflow-hidden">
            <div
              class="h-full rounded-full bg-indigo-600 transition-all duration-300"
              :style="{ width: `${(fcIndex / Math.max(1, deck.cards.length)) * 100}%` }"
            />
          </div>
        </div>
        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-black text-emerald-600">
          <UIcon
            name="i-lucide-check"
            class="size-3.5"
          />
          {{ fcKnown }}
        </span>
      </footer>
    </template>
  </div>
</template>
