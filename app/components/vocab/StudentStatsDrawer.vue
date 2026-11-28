<script setup lang="ts">
/**
 * Per-student vocabulary drilldown: shows word-by-word Leitner mastery status (Known, Learning,
 * Struggling, New, Due) and chronological round attempt history (score, XP, duration, missed words).
 * Reusable from both the Group → Vocabulary tab and the Deck → Stats tab.
 */
type WordStatus = 'new' | 'struggling' | 'learning' | 'known'

interface DrilldownWord {
  id: string
  deckId?: string
  deckTitle?: string
  position: number
  term: string
  partOfSpeech: string | null
  definition: string
  translationUz: string | null
  translationRu: string | null
  box: number
  status: WordStatus
  due: boolean
  correct: number
  wrong: number
  accuracy: number | null
  lastAt: string | null
}

interface DrilldownAttempt {
  id: string
  deckId: string
  deckTitle: string
  total: number
  correct: number
  wrong: number
  accuracy: number
  xpGained: number
  durationSeconds: number | null
  createdAt: string
  items: { cardId: string, term: string, correct: boolean }[]
}

interface DrilldownPayload {
  student: { id: string, name: string, avatarUrl: string | null }
  deck: { id: string, title: string, level: string | null } | null
  availableDecks?: { id: string, title: string, level: string | null }[]
  summary: {
    total: number
    known: number
    learning: number
    struggling: number
    newCount: number
    due: number
    attempts: number
    totalCorrect: number
    totalWrong: number
    accuracy: number | null
    lastAt: string | null
  }
  words: DrilldownWord[]
  attempts: DrilldownAttempt[]
}

const props = defineProps<{
  groupId?: string | null
  deckId?: string | null
  userId: string | null
  studentName?: string
}>()

const open = defineModel<boolean>('open', { default: false })
const { t, locale } = useI18n()

const ALL_DECKS = '__ALL__'
const selectedDeck = ref<string>(props.deckId || ALL_DECKS)
watch(() => [props.deckId, props.userId, open.value], () => {
  if (open.value) selectedDeck.value = props.deckId || ALL_DECKS
})

const tab = ref<'words' | 'attempts'>('words')
const wordFilter = ref<'all' | WordStatus | 'due'>('all')
const wordSearch = ref('')
watch([() => props.userId, open], () => {
  wordFilter.value = 'all'
  wordSearch.value = ''
})

const data = ref<DrilldownPayload | null>(null)
const loading = ref(false)
const loadError = ref<string | null>(null)

async function fetchDetail() {
  if (!open.value || !props.userId) return
  loading.value = true
  loadError.value = null
  try {
    if (props.groupId) {
      const query = selectedDeck.value !== ALL_DECKS ? { deckId: selectedDeck.value } : undefined
      data.value = await $fetch<DrilldownPayload>(`/api/groups/${props.groupId}/vocab/student/${props.userId}`, { query })
    } else if (props.deckId) {
      data.value = await $fetch<DrilldownPayload>(`/api/vocab/decks/${props.deckId}/stats/student/${props.userId}`)
    }
  } catch (e) {
    loadError.value = errorMessage(e)
    data.value = null
  } finally {
    loading.value = false
  }
}

watch([open, () => props.userId, () => props.groupId, () => props.deckId, selectedDeck], () => {
  if (open.value && props.userId) fetchDetail()
}, { immediate: true })

const deckOptions = computed(() => {
  const list = data.value?.availableDecks ?? []
  if (!props.groupId || list.length <= 1) return []
  return [
    { label: t('vocab.allDecks'), value: ALL_DECKS },
    ...list.map(d => ({ label: d.level ? `${d.title} (${d.level})` : d.title, value: d.id }))
  ]
})

const tabItems = computed(() => [
  { label: `${t('vocab.wordsTab')} (${data.value?.summary.total ?? 0})`, value: 'words', icon: 'i-lucide-book-open-text' },
  { label: `${t('vocab.attemptsTab')} (${data.value?.summary.attempts ?? 0})`, value: 'attempts', icon: 'i-lucide-history' }
])

const statusFilters = computed(() => {
  const s = data.value?.summary
  return [
    { label: t('vocab.filterAll'), value: 'all' as const, count: s?.total ?? 0 },
    { label: t('vocab.statusStruggling'), value: 'struggling' as const, count: s?.struggling ?? 0 },
    { label: t('vocab.statusLearning'), value: 'learning' as const, count: s?.learning ?? 0 },
    { label: t('vocab.statusKnown'), value: 'known' as const, count: s?.known ?? 0 },
    { label: t('vocab.statusNew'), value: 'new' as const, count: s?.newCount ?? 0 },
    { label: t('vocab.statusDue'), value: 'due' as const, count: s?.due ?? 0 }
  ]
})

const filteredWords = computed(() => {
  const q = wordSearch.value.trim().toLowerCase()
  return (data.value?.words ?? []).filter((w) => {
    if (wordFilter.value === 'due' && !w.due) return false
    if (wordFilter.value !== 'all' && wordFilter.value !== 'due' && w.status !== wordFilter.value) return false
    if (q && !w.term.toLowerCase().includes(q) && !w.definition.toLowerCase().includes(q)) return false
    return true
  })
})

const statusColor = (s: WordStatus) => (s === 'known' ? 'success' : s === 'struggling' ? 'error' : s === 'learning' ? 'primary' : 'neutral')
const statusLabel = (s: WordStatus) => t(s === 'known' ? 'vocab.statusKnown' : s === 'struggling' ? 'vocab.statusStruggling' : s === 'learning' ? 'vocab.statusLearning' : 'vocab.statusNew')
const accColor = (a: number | null) => (a == null ? 'text-dimmed' : a >= 80 ? 'text-success' : a >= 60 ? 'text-warning' : 'text-error')
const translationOf = (w: DrilldownWord) => (locale.value === 'uz' ? w.translationUz : locale.value === 'ru' ? w.translationRu : null) || null
const fmtDuration = (sec: number | null) => {
  if (!sec) return null
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return m ? `${m}m ${s}s` : `${s}s`
}
const fmtDate = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const say = (term: string) => speakWord(term)
</script>

<template>
  <USlideover
    v-model:open="open"
    :title="data?.student.name || studentName || t('vocab.student')"
    :description="data?.deck?.title || (groupId ? t('vocab.allDecks') : undefined)"
    :ui="{ content: 'sm:max-w-2xl' }"
  >
    <template #body>
      <div
        v-if="loading && !data"
        class="grid gap-3"
      >
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <USkeleton
            v-for="i in 4"
            :key="i"
            class="h-16 rounded-xl"
          />
        </div>
        <USkeleton class="h-64 rounded-xl" />
      </div>

      <UEmpty
        v-else-if="loadError"
        icon="i-lucide-circle-alert"
        :title="t('res.notLoaded')"
        :description="loadError"
      />

      <div
        v-else-if="data"
        class="flex flex-col gap-4"
        data-testid="vocab-student-drawer"
      >
        <div
          v-if="deckOptions.length"
          class="flex items-center gap-2"
        >
          <span class="text-xs font-semibold text-muted">{{ t('vocab.deckFilter') }}</span>
          <USelect
            v-model="selectedDeck"
            :items="deckOptions"
            size="sm"
            class="flex-1 sm:max-w-xs"
          />
        </div>

        <!-- Summary KPI strip -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div class="rounded-xl bg-elevated/50 ring ring-default p-3">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-muted">
              {{ t('vocab.attemptsCol') }}
            </p>
            <p class="text-xl font-extrabold text-highlighted tabular-nums mt-0.5">
              {{ data.summary.attempts }}
            </p>
            <p class="text-[11px] text-dimmed truncate">
              {{ data.summary.lastAt ? relativeTime(data.summary.lastAt) : '—' }}
            </p>
          </div>
          <div class="rounded-xl bg-elevated/50 ring ring-default p-3">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-muted">
              {{ t('vocab.statusKnown') }}
            </p>
            <p class="text-xl font-extrabold text-success tabular-nums mt-0.5">
              {{ data.summary.known }}<span class="text-sm font-semibold text-dimmed">/{{ data.summary.total }}</span>
            </p>
            <p class="text-[11px] text-dimmed">
              {{ data.summary.total ? Math.round(data.summary.known / data.summary.total * 100) : 0 }}% {{ t('vocab.masteredShort') }}
            </p>
          </div>
          <div class="rounded-xl bg-elevated/50 ring ring-default p-3">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-muted">
              {{ t('game.accuracy') }}
            </p>
            <p
              class="text-xl font-extrabold tabular-nums mt-0.5"
              :class="accColor(data.summary.accuracy)"
            >
              {{ data.summary.accuracy == null ? '—' : `${data.summary.accuracy}%` }}
            </p>
            <p class="text-[11px] text-dimmed tabular-nums">
              {{ data.summary.totalCorrect }}✓ · {{ data.summary.totalWrong }}✗
            </p>
          </div>
          <div class="rounded-xl bg-elevated/50 ring ring-default p-3">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-muted">
              {{ t('vocab.statusStruggling') }}
            </p>
            <p
              class="text-xl font-extrabold tabular-nums mt-0.5"
              :class="data.summary.struggling ? 'text-error' : 'text-highlighted'"
            >
              {{ data.summary.struggling }}
            </p>
            <p class="text-[11px] text-dimmed tabular-nums">
              {{ data.summary.learning }} {{ t('vocab.statusLearning').toLowerCase() }} · {{ data.summary.newCount }} {{ t('vocab.statusNew').toLowerCase() }}
            </p>
          </div>
        </div>

        <UTabs
          v-model="tab"
          :items="tabItems"
          :content="false"
          size="sm"
        />

        <!-- WORDS TAB -->
        <div
          v-if="tab === 'words'"
          class="flex flex-col gap-3"
        >
          <div class="flex flex-wrap items-center gap-2">
            <UInput
              v-model="wordSearch"
              icon="i-lucide-search"
              :placeholder="t('vocab.searchCards')"
              size="sm"
              class="w-full sm:w-56"
            />
            <div class="flex flex-wrap gap-1">
              <UButton
                v-for="f in statusFilters"
                :key="f.value"
                :label="`${f.label} (${f.count})`"
                size="xs"
                :color="wordFilter === f.value ? 'primary' : 'neutral'"
                :variant="wordFilter === f.value ? 'soft' : 'ghost'"
                @click="wordFilter = f.value"
              />
            </div>
          </div>

          <UEmpty
            v-if="!filteredWords.length"
            icon="i-lucide-search-x"
            :title="t('vocab.noMatch')"
            variant="naked"
          />

          <ul
            v-else
            class="divide-y divide-default rounded-xl ring ring-default overflow-hidden bg-default"
          >
            <li
              v-for="w in filteredWords"
              :key="w.id"
              class="p-3 flex flex-wrap items-start justify-between gap-2"
              data-testid="student-word-row"
            >
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="font-bold text-highlighted">{{ w.term }}</span>
                  <UButton
                    icon="i-lucide-volume-2"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    :aria-label="t('game.listen')"
                    @click="say(w.term)"
                  />
                  <span
                    v-if="w.partOfSpeech"
                    class="text-xs text-dimmed"
                  >{{ w.partOfSpeech }}</span>
                  <UBadge
                    v-if="w.deckTitle && !data.deck"
                    :label="w.deckTitle"
                    color="neutral"
                    variant="subtle"
                    size="xs"
                  />
                </div>
                <p class="text-xs text-muted mt-0.5 line-clamp-2">
                  {{ w.definition }}
                  <span
                    v-if="translationOf(w)"
                    class="text-dimmed"
                  > — {{ translationOf(w) }}</span>
                </p>
              </div>

              <div class="flex flex-col items-end gap-1 shrink-0">
                <div class="flex items-center gap-1.5">
                  <UBadge
                    v-if="w.due && w.status !== 'new'"
                    :label="t('vocab.statusDue')"
                    color="warning"
                    variant="outline"
                    size="xs"
                  />
                  <UBadge
                    :label="statusLabel(w.status)"
                    :color="statusColor(w.status)"
                    variant="soft"
                    size="xs"
                  />
                </div>
                <div class="flex items-center gap-2 text-[11px] text-muted tabular-nums">
                  <span
                    class="inline-flex items-center gap-0.5"
                    :title="t('vocab.boxLabel', { box: w.box })"
                  >
                    <span
                      v-for="n in 5"
                      :key="n"
                      class="size-1.5 rounded-full"
                      :class="n <= w.box ? (w.status === 'known' ? 'bg-success' : w.status === 'struggling' ? 'bg-error' : 'bg-primary') : 'bg-accented'"
                    />
                  </span>
                  <span v-if="w.correct + w.wrong">
                    <span class="text-success font-semibold">{{ w.correct }}✓</span>
                    /
                    <span :class="w.wrong ? 'text-error font-semibold' : ''">{{ w.wrong }}✗</span>
                    <span
                      v-if="w.accuracy != null"
                      class="ms-1"
                    >({{ w.accuracy }}%)</span>
                  </span>
                  <span
                    v-else
                    class="text-dimmed"
                  >{{ t('vocab.notPracticed') }}</span>
                </div>
              </div>
            </li>
          </ul>
        </div>

        <!-- ATTEMPTS TAB -->
        <div
          v-else
          class="flex flex-col gap-2.5"
        >
          <UEmpty
            v-if="!data.attempts.length"
            icon="i-lucide-history"
            :title="t('vocab.noAttemptsTitle')"
            :description="t('vocab.noAttemptsText')"
            variant="naked"
          />

          <UCard
            v-for="(a, idx) in data.attempts"
            :key="a.id"
            variant="subtle"
            :ui="{ body: 'p-3 sm:p-3.5 flex flex-col gap-2' }"
            data-testid="student-attempt-row"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2">
                <UBadge
                  :label="`#${data.attempts.length - idx}`"
                  color="neutral"
                  variant="subtle"
                  size="xs"
                />
                <span class="text-xs font-semibold text-highlighted">{{ fmtDate(a.createdAt) }}</span>
                <UBadge
                  v-if="!data.deck && a.deckTitle"
                  :label="a.deckTitle"
                  color="neutral"
                  variant="outline"
                  size="xs"
                />
              </div>
              <div class="flex items-center gap-2 text-xs tabular-nums">
                <UBadge
                  :label="`${a.correct}/${a.total} (${a.accuracy}%)`"
                  :color="a.accuracy >= 80 ? 'success' : a.accuracy >= 60 ? 'warning' : 'error'"
                  variant="soft"
                  size="xs"
                />
                <span
                  v-if="a.xpGained"
                  class="inline-flex items-center gap-0.5 font-bold text-xp"
                >
                  <UIcon
                    name="i-lucide-zap"
                    class="size-3.5"
                  />+{{ a.xpGained }}
                </span>
                <span
                  v-if="fmtDuration(a.durationSeconds)"
                  class="text-muted"
                >{{ fmtDuration(a.durationSeconds) }}</span>
              </div>
            </div>

            <div
              v-if="a.items.length"
              class="flex flex-wrap gap-1"
            >
              <UBadge
                v-for="item in a.items"
                :key="`${a.id}-${item.cardId}`"
                :label="item.term"
                :icon="item.correct ? 'i-lucide-check' : 'i-lucide-x'"
                :color="item.correct ? 'success' : 'error'"
                variant="subtle"
                size="xs"
              />
            </div>
          </UCard>
        </div>
      </div>
    </template>
  </USlideover>
</template>
