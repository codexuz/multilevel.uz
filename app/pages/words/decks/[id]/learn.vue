<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import type { VocabCard } from '~/utils/vocab'

/**
 * Memorize a deck a teacher set: the words one by one on Discover's Flashcards
 * (components/vocab/ReviewDeck.vue), as they are there. "I know it" and "Still learning" move
 * each word on its schedule when the round ends, as a round of the game does.
 */
definePageMeta({ layout: 'game' })

const { t } = useI18n()
const route = useRoute()
const toast = useToast()
const deckId = computed(() => String(route.params.id))
const deckPath = computed(() => `/words/decks/${deckId.value}`)
const playPath = computed(() => `/words/play?deck=${deckId.value}`)

const { data, error } = await useFetch<{ deck: { title: string }, cards: VocabCard[] }>(() => `/api/me/decks/${deckId.value}`)
if (error.value) throw createError({ statusCode: 404, statusMessage: t('deckStudy.notFound'), fatal: true })
useSeoMeta({ title: () => (data.value ? `${data.value.deck.title} · ${t('deckStudy.memorize')}` : t('deckStudy.memorize')), robots: 'noindex' })

const muted = ref(false)
const round = ref(0)
const finished = ref(false)
const saving = ref(false)
const xpEarned = ref(0)
const marks = ref<Record<string, boolean>>({})
const known = computed(() => Object.values(marks.value).filter(Boolean).length)
const learning = computed(() => Object.values(marks.value).filter(v => !v).length)
const startedAt = ref(Date.now())

const modeMenu = computed<DropdownMenuItem[][]>(() => [[
  { label: t('deckStudy.memorize'), icon: 'i-lucide-brain' },
  { label: t('deckStudy.startPlaying'), icon: 'i-lucide-gamepad-2', to: playPath.value }
]])

function rate(cardId: string, isKnown: boolean) {
  marks.value = { ...marks.value, [cardId]: isKnown }
}

async function done() {
  finished.value = true
  const answers = Object.entries(marks.value).map(([cardId, correct]) => ({ cardId, correct }))
  if (!answers.length) return
  saving.value = true
  try {
    const durationSeconds = Math.max(1, Math.round((Date.now() - startedAt.value) / 1000))
    const r = await $fetch<{ xpGained: number }>(`/api/me/decks/${deckId.value}/answers`, { method: 'POST', body: { answers, durationSeconds } })
    xpEarned.value = r.xpGained
    refreshXp()
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

function again() {
  marks.value = {}
  xpEarned.value = 0
  finished.value = false
  startedAt.value = Date.now()
  round.value++
}
</script>

<template>
  <VocabReviewDeck
    v-if="data && data.cards.length && !finished"
    :key="round"
    v-model:muted="muted"
    :title="data.deck.title"
    :cards="data.cards"
    :mode-menu="modeMenu"
    :mode-label="t('deckStudy.memorize')"
    :close-to="deckPath"
    :crumb="{ label: t('words.myWords'), to: '/words?tab=decks' }"
    @rate="rate"
    @done="done"
  />
  <main
    v-else-if="data"
    class="min-h-dvh grid place-items-center bg-default px-4 py-10"
  >
    <div
      class="w-full max-w-md flex flex-col items-center text-center gap-5"
      data-testid="learn-done"
    >
      <MeeMascot
        :mood="data.cards.length ? 'cheer' : 'think'"
        :size="120"
      />
      <div class="flex flex-col gap-1.5">
        <h1 class="text-2xl sm:text-3xl font-extrabold text-highlighted">
          {{ data.cards.length ? t('deckStudy.learnDone') : t('deckStudy.emptyDeck') }}
        </h1>
        <p
          v-if="data.cards.length"
          class="text-muted"
        >
          {{ t('deckStudy.learnDoneText', { title: data.deck.title }) }}
        </p>
      </div>
      <div
        v-if="known + learning"
        class="grid grid-cols-2 gap-3 w-full"
      >
        <div class="tile p-4">
          <p class="text-3xl font-extrabold text-success tabular-nums">
            {{ known }}
          </p>
          <p class="text-sm text-muted">
            {{ t('discover.gotIt') }}
          </p>
        </div>
        <div class="tile p-4">
          <p class="text-3xl font-extrabold text-warning tabular-nums">
            {{ learning }}
          </p>
          <p class="text-sm text-muted">
            {{ t('discover.stillLearning') }}
          </p>
        </div>
      </div>
      <UBadge
        v-if="xpEarned"
        :label="`+${xpEarned} XP`"
        icon="i-lucide-zap"
        color="warning"
        variant="soft"
        size="lg"
      />
      <div class="grid grid-cols-2 gap-2.5 w-full">
        <UButton
          :label="t('deckStudy.learnAgain')"
          icon="i-lucide-rotate-ccw"
          color="neutral"
          variant="outline"
          size="lg"
          class="justify-center"
          :disabled="saving || !data.cards.length"
          @click="again"
        />
        <UButton
          :to="playPath"
          :label="t('deckStudy.startPlaying')"
          icon="i-lucide-gamepad-2"
          size="lg"
          class="justify-center"
          :disabled="!data.cards.length"
        />
      </div>
      <UButton
        :to="deckPath"
        :label="t('deckStudy.toDeck')"
        color="neutral"
        variant="link"
      />
    </div>
  </main>
</template>
