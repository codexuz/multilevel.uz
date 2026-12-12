<script setup lang="ts">
import type { BreadcrumbItem } from '@nuxt/ui'

interface DeckWordItem {
  id: string
  position: number
  term: string
  partOfSpeech: string | null
  ipa: string | null
  definition: string
  example: string | null
  translationUz: string | null
  translationRu: string | null
  imageUrl?: string | null
  box: number
  status: 'new' | 'learning' | 'known'
  due: boolean
  correct: number
  wrong: number
}

interface DeckDetailPayload {
  deck: {
    id: string
    title: string
    description: string | null
    category: string | null
    topic: string | null
    level: string | null
    teacher: string | null
  }
  stats: {
    total: number
    newCount: number
    learning: number
    known: number
    due: number
  }
  cards: DeckWordItem[]
}

const { t, locale } = useI18n()
const route = useRoute()
const deckId = computed(() => String(route.params.id))
const playPath = computed(() => `/words/play?deck=${deckId.value}`)
const learnPath = computed(() => `/words/decks/${deckId.value}/learn`)

const { data, status, error } = await useFetch<DeckDetailPayload>(() => `/api/me/decks/${deckId.value}`)

if (error.value) {
  throw createError({ statusCode: 404, statusMessage: t('deckStudy.notFound'), fatal: true })
}

useSeoMeta({
  title: () => (data.value ? `${data.value.deck.title} · ${t('words.myWords')}` : t('words.tabDecks')),
  robots: 'noindex'
})

const breadcrumbs = computed<BreadcrumbItem[]>(() => {
  if (!data.value) return []
  return [
    { label: t('words.myWords'), icon: 'i-lucide-book-open-text', to: '/words' },
    { label: t('words.tabDecks'), icon: 'i-lucide-layers', to: '/words?tab=decks' },
    { label: data.value.deck.title }
  ]
})

const masteryPct = computed(() => {
  const total = data.value?.stats.total ?? 0
  return total ? Math.round(((data.value?.stats.known ?? 0) / total) * 100) : 0
})

const translationOf = (c: DeckWordItem) => {
  if (locale.value === 'uz') return c.translationUz || c.translationRu || null
  if (locale.value === 'ru') return c.translationRu || c.translationUz || null
  return null
}

const statusBadge = (c: DeckWordItem) => {
  if (c.status === 'known') return { label: t('words.showKnown'), color: 'success' as const, icon: 'i-lucide-circle-check' }
  if (c.status === 'learning') return { label: t('words.showLearning'), color: 'warning' as const, icon: 'i-lucide-flame' }
  return { label: t('words.showNew'), color: 'info' as const, icon: 'i-lucide-sparkles' }
}

// ---- Pronounce with Speechify TTS (browser fallback) ----
const canSpeak = ref(false)
function speak(word: string) {
  speakWord(word)
}

// ---- Word list: search and filter ----
const search = ref('')
const filter = ref<'all' | 'due' | 'new' | 'learning' | 'known'>('all')

const filteredCards = computed(() => {
  const list = data.value?.cards ?? []
  const q = search.value.trim().toLowerCase()
  return list.filter((c) => {
    if (filter.value === 'due' && !c.due) return false
    if (filter.value === 'new' && c.status !== 'new') return false
    if (filter.value === 'learning' && c.status !== 'learning') return false
    if (filter.value === 'known' && c.status !== 'known') return false
    if (!q) return true
    return (
      c.term.toLowerCase().includes(q)
      || c.definition.toLowerCase().includes(q)
      || (c.translationUz ?? '').toLowerCase().includes(q)
      || (c.translationRu ?? '').toLowerCase().includes(q)
    )
  })
})

onMounted(() => {
  canSpeak.value = canSpeakWords()
})
onBeforeUnmount(() => stopSpeaking())
</script>

<template>
  <AppPage
    :title="data?.deck.title || t('words.tabDecks')"
    back="/words?tab=decks"
    icon="i-lucide-layers"
    wide
  >
    <UContainer class="max-w-4xl px-0 pb-16 lg:pb-0 flex flex-col gap-4 sm:gap-5 min-w-0">
      <USkeleton
        v-if="status === 'pending' && !data"
        class="h-48 w-full rounded-2xl"
      />

      <template v-else-if="data">
        <UBreadcrumb
          :items="breadcrumbs"
          class="max-sm:hidden"
        />

        <!-- The deck, how far I am, and the two ways to study it -->
        <UCard :ui="{ body: 'p-4 sm:p-6 flex flex-col gap-5' }">
          <div class="flex flex-col gap-2 min-w-0">
            <div
              v-if="data.deck.level || data.deck.category || data.deck.topic || data.deck.teacher"
              class="flex flex-wrap items-center gap-1.5"
            >
              <UBadge
                v-if="data.deck.level"
                :label="data.deck.level"
                color="primary"
                variant="subtle"
                size="sm"
              />
              <UBadge
                v-if="data.deck.category"
                :label="data.deck.category"
                color="neutral"
                variant="outline"
                size="sm"
              />
              <UBadge
                v-if="data.deck.topic"
                :label="data.deck.topic"
                color="neutral"
                variant="subtle"
                size="sm"
              />
              <UBadge
                v-if="data.deck.teacher"
                icon="i-lucide-user"
                :label="data.deck.teacher"
                color="neutral"
                variant="subtle"
                size="sm"
              />
            </div>
            <h2 class="text-xl sm:text-3xl font-extrabold text-highlighted break-words">
              {{ data.deck.title }}
            </h2>
            <p class="text-sm text-muted">
              {{ data.deck.description || t('deckStudy.guidebookHint') }}
            </p>
          </div>

          <div
            v-if="data.stats.total"
            class="flex flex-col gap-2"
          >
            <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
              <span class="font-bold text-highlighted tabular-nums">
                {{ t('deckStudy.masteryProgress', { known: data.stats.known, total: data.stats.total }) }}
              </span>
              <span class="flex flex-wrap gap-x-3 text-xs font-bold tabular-nums">
                <span class="text-info">{{ t('words.showNew') }} {{ data.stats.newCount }}</span>
                <span class="text-warning">{{ t('words.showLearning') }} {{ data.stats.learning }}</span>
                <span class="text-success">{{ t('words.showKnown') }} {{ data.stats.known }}</span>
              </span>
            </div>
            <div class="h-3 rounded-full bg-accented/70 overflow-hidden">
              <div
                class="h-full rounded-full bg-correct transition-[width] duration-500"
                :style="{ width: `${masteryPct}%` }"
              />
            </div>
          </div>

          <div
            v-if="data.stats.total"
            class="grid grid-cols-2 gap-2.5 sm:gap-3"
          >
            <UButton
              :to="learnPath"
              :label="t('deckStudy.memorize')"
              icon="i-lucide-brain"
              color="neutral"
              variant="outline"
              size="xl"
              class="justify-center"
              data-testid="deck-learn"
            />
            <UButton
              :to="playPath"
              :label="t('deckStudy.startPlaying')"
              icon="i-lucide-gamepad-2"
              size="xl"
              class="justify-center"
              data-testid="deck-start-play"
            />
          </div>
        </UCard>

        <UCard v-if="!data.cards.length">
          <UEmpty
            icon="i-lucide-layers"
            :title="t('deckStudy.emptyDeck')"
            variant="naked"
          />
        </UCard>

        <!-- The words -->
        <template v-else>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h3 class="text-lg font-extrabold text-highlighted">
              {{ t('deckStudy.words', { n: data.stats.total }) }}
            </h3>
            <UInput
              v-model="search"
              icon="i-lucide-search"
              :placeholder="t('deckStudy.searchPlaceholder')"
              class="w-full sm:w-72"
            />
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <UButton
              v-for="f in ([
                { v: 'all', label: t('words.showAll'), n: data.stats.total, color: 'primary' },
                { v: 'due', label: t('words.showDue'), n: data.stats.due, color: 'primary' },
                { v: 'new', label: t('words.showNew'), n: data.stats.newCount, color: 'info' },
                { v: 'learning', label: t('words.showLearning'), n: data.stats.learning, color: 'warning' },
                { v: 'known', label: t('words.showKnown'), n: data.stats.known, color: 'success' }
              ] as const)"
              :key="f.v"
              :label="`${f.label} (${f.n})`"
              :color="filter === f.v ? f.color : 'neutral'"
              :variant="filter === f.v ? 'solid' : 'outline'"
              size="xs"
              @click="filter = f.v"
            />
          </div>

          <ul
            v-if="filteredCards.length"
            class="rounded-[var(--card-radius)] ring-1 ring-default divide-y divide-default bg-default overflow-hidden"
            data-testid="deck-word-list"
          >
            <li
              v-for="card in filteredCards"
              :key="card.id"
              class="flex items-start gap-3 p-3.5 sm:p-4"
            >
              <img
                v-if="card.imageUrl"
                :src="card.imageUrl"
                alt=""
                loading="lazy"
                class="size-14 rounded-lg object-cover shrink-0"
              >
              <div class="min-w-0 flex-1 flex flex-col gap-1">
                <div class="flex flex-wrap items-baseline gap-x-2">
                  <span class="font-extrabold text-highlighted break-words">{{ card.term }}</span>
                  <span
                    v-if="card.ipa || card.partOfSpeech"
                    class="text-xs text-muted"
                  >{{ [card.ipa, card.partOfSpeech].filter(Boolean).join(' · ') }}</span>
                </div>
                <p
                  v-if="translationOf(card)"
                  class="text-sm font-bold text-primary break-words"
                >
                  {{ translationOf(card) }}
                </p>
                <p class="text-sm text-toned break-words">
                  {{ card.definition }}
                </p>
                <p
                  v-if="card.example"
                  class="text-sm text-muted italic break-words"
                >
                  “{{ card.example }}”
                </p>
              </div>
              <div class="flex items-center gap-1 shrink-0">
                <UBadge
                  :label="statusBadge(card).label"
                  :color="statusBadge(card).color"
                  variant="soft"
                  size="sm"
                  class="max-sm:hidden"
                />
                <UIcon
                  :name="statusBadge(card).icon"
                  class="size-4 sm:hidden"
                  :class="card.status === 'known' ? 'text-success' : card.status === 'learning' ? 'text-warning' : 'text-info'"
                />
                <UButton
                  v-if="canSpeak"
                  icon="i-lucide-volume-2"
                  :aria-label="t('deckStudy.listen')"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  square
                  @click="speak(card.term)"
                />
              </div>
            </li>
          </ul>
          <UEmpty
            v-else
            icon="i-lucide-search-x"
            :title="t('deckStudy.noMatching')"
            variant="naked"
          />
        </template>
      </template>
    </UContainer>
  </AppPage>
</template>
