<script setup lang="ts">
import { downloadBlob } from '~/services/http'

/**
 * Deck analytics dashboard for teachers: Students progress & attempts, Per-word difficulty ranking,
 * interactive Student × Word mastery matrix, and CSV exports (students / words / matrix).
 */
type WordStatus = 'new' | 'struggling' | 'learning' | 'known'

interface StudentStat {
  id: string
  name: string
  avatarUrl: string | null
  groupNames: string[]
  attempts: number
  known: number
  learning: number
  struggling: number
  newCount: number
  total: number
  masteryPct: number
  correct: number
  wrong: number
  accuracy: number | null
  lastAt: string | null
}

interface WordStat {
  id: string
  position: number
  term: string
  partOfSpeech: string | null
  definition: string
  translationUz: string | null
  translationRu: string | null
  known: number
  learning: number
  struggling: number
  newCount: number
  totalStudents: number
  totalCorrect: number
  totalWrong: number
  accuracy: number | null
  strugglingStudents: { id: string, name: string }[]
}

interface DeckStatsPayload {
  deck: { id: string, title: string, level: string | null }
  classes: { id: string, name: string }[]
  selectedGroupId: string | null
  overview: {
    totalStudents: number
    activeStudents: number
    totalCards: number
    totalAttempts: number
    avgMasteryPct: number
    avgAccuracy: number | null
    strugglingWords: number
  }
  students: StudentStat[]
  words: WordStat[]
  matrix: Record<string, Record<string, { status: WordStatus, box: number, correct: number, wrong: number }>>
}

const props = defineProps<{ deckId: string }>()
const { t } = useI18n()
const toast = useToast()

const ALL = '__ALL__'
const selectedGroup = ref<string>(ALL)
const view = ref<'students' | 'words' | 'matrix'>('students')
const search = ref('')
const wordSort = ref<'hardest' | 'order'>('hardest')

const query = computed(() => (selectedGroup.value !== ALL ? { groupId: selectedGroup.value } : {}))
const { data, status, refresh } = await useFetch<DeckStatsPayload>(() => `/api/vocab/decks/${props.deckId}/stats`, { query, lazy: true })

const groupItems = computed(() => [
  { label: t('res.allClasses'), value: ALL },
  ...(data.value?.classes ?? []).map(c => ({ label: c.name, value: c.id }))
])

const viewItems = computed(() => [
  { label: `${t('vocab.studentsTab')} (${data.value?.students.length ?? 0})`, value: 'students', icon: 'i-lucide-users' },
  { label: `${t('vocab.wordsTab')} (${data.value?.words.length ?? 0})`, value: 'words', icon: 'i-lucide-book-open-text' },
  { label: t('vocab.matrixTab'), value: 'matrix', icon: 'i-lucide-grid-3x3' }
])

const csvUrl = (kind: 'students' | 'words' | 'matrix') => {
  const qs = new URLSearchParams({ view: kind })
  if (selectedGroup.value !== ALL) qs.set('groupId', selectedGroup.value)
  return `/api/vocab/decks/${props.deckId}/stats.csv?${qs.toString()}`
}

const exportingCsv = ref(false)
async function exportCsv(kind: 'students' | 'words' | 'matrix') {
  if (exportingCsv.value) return
  exportingCsv.value = true
  try {
    await downloadBlob(csvUrl(kind))
  } catch (e) {
    toast.add({ title: t('res.notLoaded'), description: errorMessage(e), color: 'error' })
  } finally {
    exportingCsv.value = false
  }
}

const exportItems = computed(() => [[
  { label: t('vocab.exportStudentsCsv'), icon: 'i-lucide-users', onSelect: () => exportCsv('students') },
  { label: t('vocab.exportWordsCsv'), icon: 'i-lucide-book-open-text', onSelect: () => exportCsv('words') },
  { label: t('vocab.exportMatrixCsv'), icon: 'i-lucide-grid-3x3', onSelect: () => exportCsv('matrix') }
]])

const filteredStudents = computed(() => {
  const q = search.value.trim().toLowerCase()
  const list = data.value?.students ?? []
  return q ? list.filter(s => s.name.toLowerCase().includes(q) || s.groupNames.some(g => g.toLowerCase().includes(q))) : list
})

const filteredWords = computed(() => {
  const q = search.value.trim().toLowerCase()
  const list = [...(data.value?.words ?? [])]
  if (wordSort.value === 'hardest') {
    list.sort((a, b) => {
      if (b.struggling !== a.struggling) return b.struggling - a.struggling
      const accA = a.accuracy ?? 101
      const accB = b.accuracy ?? 101
      if (accA !== accB) return accA - accB
      return b.totalWrong - a.totalWrong || a.position - b.position
    })
  }
  return q ? list.filter(w => w.term.toLowerCase().includes(q) || w.definition.toLowerCase().includes(q)) : list
})

const matrixWords = computed(() => {
  const q = search.value.trim().toLowerCase()
  const all = data.value?.words ?? []
  if (!q) return all
  const matchedWords = all.filter(w => w.term.toLowerCase().includes(q))
  return matchedWords.length ? matchedWords : all
})

const drawerOpen = ref(false)
const drawerStudent = ref<{ id: string, name: string } | null>(null)
function openStudent(id: string, name: string) {
  drawerStudent.value = { id, name }
  drawerOpen.value = true
}

const accColor = (a: number | null) => (a == null ? 'text-dimmed' : a >= 80 ? 'text-success' : a >= 60 ? 'text-warning' : 'text-error')
const segPct = (n: number, total: number) => (total ? `${Math.round(n / total * 100)}%` : '0%')
const cellClass = (status?: WordStatus) => {
  if (status === 'known') return 'bg-success/20 text-success border-success/40'
  if (status === 'struggling') return 'bg-error/20 text-error border-error/40'
  if (status === 'learning') return 'bg-primary/15 text-primary border-primary/30'
  return 'bg-elevated/70 text-dimmed border-default'
}
const cellTooltip = (word: WordStat, cell?: { status: WordStatus, box: number, correct: number, wrong: number }) => {
  if (!cell) return `${word.term}: ${t('vocab.statusNew')}`
  const st = t(cell.status === 'known' ? 'vocab.statusKnown' : cell.status === 'struggling' ? 'vocab.statusStruggling' : 'vocab.statusLearning')
  return `${word.term}: ${st} · ${t('vocab.boxLabel', { box: cell.box })} · ${cell.correct}✓ ${cell.wrong}✗`
}
const say = (term: string) => speakWord(term)
</script>

<template>
  <div
    class="flex flex-col gap-4"
    data-testid="deck-stats"
  >
    <USkeleton
      v-if="status === 'pending' && !data"
      class="h-64 rounded-xl"
    />

    <template v-else-if="data">
      <!-- Overview KPI strip -->
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <UCard :ui="{ body: 'p-3.5 sm:p-4' }">
          <p class="text-xs font-semibold text-muted">
            {{ t('vocab.activeStudents') }}
          </p>
          <p class="text-2xl font-extrabold text-highlighted tabular-nums mt-1">
            {{ data.overview.activeStudents }}<span class="text-sm font-semibold text-dimmed">/{{ data.overview.totalStudents }}</span>
          </p>
        </UCard>
        <UCard :ui="{ body: 'p-3.5 sm:p-4' }">
          <p class="text-xs font-semibold text-muted">
            {{ t('vocab.totalAttempts') }}
          </p>
          <p class="text-2xl font-extrabold text-highlighted tabular-nums mt-1">
            {{ data.overview.totalAttempts }}
          </p>
        </UCard>
        <UCard :ui="{ body: 'p-3.5 sm:p-4' }">
          <p class="text-xs font-semibold text-muted">
            {{ t('vocab.avgMastery') }}
          </p>
          <p class="text-2xl font-extrabold text-success tabular-nums mt-1">
            {{ data.overview.avgMasteryPct }}%
          </p>
        </UCard>
        <UCard :ui="{ body: 'p-3.5 sm:p-4' }">
          <p class="text-xs font-semibold text-muted">
            {{ t('game.accuracy') }}
          </p>
          <p
            class="text-2xl font-extrabold tabular-nums mt-1"
            :class="accColor(data.overview.avgAccuracy)"
          >
            {{ data.overview.avgAccuracy == null ? '—' : `${data.overview.avgAccuracy}%` }}
          </p>
        </UCard>
        <UCard
          :ui="{ body: 'p-3.5 sm:p-4' }"
          class="col-span-2 sm:col-span-1"
        >
          <p class="text-xs font-semibold text-muted">
            {{ t('vocab.strugglingWords') }}
          </p>
          <p
            class="text-2xl font-extrabold tabular-nums mt-1"
            :class="data.overview.strugglingWords ? 'text-error' : 'text-highlighted'"
          >
            {{ data.overview.strugglingWords }}
          </p>
        </UCard>
      </div>

      <!-- Toolbar -->
      <div class="flex flex-wrap items-center gap-2">
        <UTabs
          v-model="view"
          :items="viewItems"
          :content="false"
          size="sm"
        />
        <div class="flex flex-wrap items-center gap-2 ms-auto">
          <USelect
            v-if="data.classes.length"
            v-model="selectedGroup"
            :items="groupItems"
            size="sm"
            class="w-44"
            data-testid="deck-stats-group"
          />
          <UInput
            v-model="search"
            icon="i-lucide-search"
            :placeholder="view === 'words' ? t('vocab.searchCards') : t('vocab.searchStudents')"
            size="sm"
            class="w-44 sm:w-52"
          />
          <UButton
            v-if="view === 'words'"
            :label="wordSort === 'hardest' ? t('vocab.sortHardest') : t('vocab.sortOrder')"
            :icon="wordSort === 'hardest' ? 'i-lucide-flame' : 'i-lucide-list-ordered'"
            size="sm"
            color="neutral"
            variant="outline"
            @click="wordSort = wordSort === 'hardest' ? 'order' : 'hardest'"
          />
          <UDropdownMenu :items="exportItems">
            <UButton
              :label="t('vocab.exportCsv')"
              icon="i-lucide-download"
              trailing-icon="i-lucide-chevron-down"
              size="sm"
              color="neutral"
              variant="outline"
              :loading="exportingCsv"
              data-testid="deck-stats-export"
            />
          </UDropdownMenu>
          <UButton
            icon="i-lucide-refresh-cw"
            size="sm"
            color="neutral"
            variant="ghost"
            :loading="status === 'pending'"
            :aria-label="t('vocab.refresh')"
            @click="refresh()"
          />
        </div>
      </div>

      <!-- Empty when no students -->
      <UEmpty
        v-if="!data.students.length && view !== 'words'"
        icon="i-lucide-users"
        :title="t('vocab.noStatsStudents')"
        :description="t('vocab.noStatsStudentsText')"
      />

      <!-- VIEW 1: STUDENTS TABLE -->
      <div
        v-else-if="view === 'students'"
        class="rounded-[var(--card-radius)] ring ring-default overflow-x-auto bg-default"
      >
        <table class="w-full text-sm min-w-[42rem]">
          <thead>
            <tr class="text-left text-xs font-bold uppercase tracking-wide text-muted border-b border-default bg-elevated/40">
              <th class="p-3">
                {{ t('vocab.student') }}
              </th>
              <th class="p-3 text-end whitespace-nowrap">
                {{ t('vocab.attemptsCol') }}
              </th>
              <th class="p-3 min-w-52">
                {{ t('vocab.wordStatusCol') }}
              </th>
              <th class="p-3 text-end">
                {{ t('game.accuracy') }}
              </th>
              <th class="p-3 whitespace-nowrap">
                {{ t('vocab.lastPlayed') }}
              </th>
              <th class="p-3 w-8" />
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr
              v-for="s in filteredStudents"
              :key="s.id"
              class="hover:bg-elevated/50 cursor-pointer transition-colors"
              data-testid="deck-student-row"
              @click="openStudent(s.id, s.name)"
            >
              <td class="p-3">
                <div class="flex items-center gap-2.5 min-w-0">
                  <UAvatar
                    :src="s.avatarUrl ?? undefined"
                    :alt="s.name"
                    size="sm"
                  />
                  <div class="min-w-0">
                    <p class="font-bold text-highlighted truncate">
                      {{ s.name }}
                    </p>
                    <div
                      v-if="s.groupNames.length"
                      class="flex flex-wrap gap-1 mt-0.5"
                    >
                      <UBadge
                        v-for="g in s.groupNames"
                        :key="g"
                        :label="g"
                        color="neutral"
                        variant="subtle"
                        size="xs"
                      />
                    </div>
                  </div>
                </div>
              </td>
              <td class="p-3 text-end font-bold tabular-nums">
                <UBadge
                  :label="String(s.attempts)"
                  :color="s.attempts ? 'primary' : 'neutral'"
                  variant="subtle"
                  size="sm"
                />
              </td>
              <td class="p-3">
                <div class="flex flex-col gap-1">
                  <div class="flex h-2.5 w-full rounded-full bg-accented/70 overflow-hidden">
                    <div
                      class="h-full bg-success"
                      :style="{ width: segPct(s.known, s.total) }"
                    />
                    <div
                      class="h-full bg-primary"
                      :style="{ width: segPct(s.learning, s.total) }"
                    />
                    <div
                      class="h-full bg-error"
                      :style="{ width: segPct(s.struggling, s.total) }"
                    />
                  </div>
                  <div class="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] tabular-nums">
                    <span class="text-success font-semibold">{{ s.known }} {{ t('vocab.statusKnown').toLowerCase() }}</span>
                    <span class="text-primary">{{ s.learning }} {{ t('vocab.statusLearning').toLowerCase() }}</span>
                    <span
                      v-if="s.struggling"
                      class="text-error font-semibold"
                    >{{ s.struggling }} {{ t('vocab.statusStruggling').toLowerCase() }}</span>
                    <span class="text-dimmed">{{ s.newCount }} {{ t('vocab.statusNew').toLowerCase() }}</span>
                  </div>
                </div>
              </td>
              <td
                class="p-3 text-end font-bold tabular-nums"
                :class="accColor(s.accuracy)"
              >
                {{ s.accuracy == null ? '—' : `${s.accuracy}%` }}
                <p
                  v-if="s.correct + s.wrong"
                  class="text-[11px] font-normal text-dimmed"
                >
                  {{ s.correct }}✓ · {{ s.wrong }}✗
                </p>
              </td>
              <td class="p-3 text-muted whitespace-nowrap text-xs">
                {{ s.lastAt ? relativeTime(s.lastAt) : '—' }}
              </td>
              <td class="p-3 text-dimmed">
                <UIcon
                  name="i-lucide-chevron-right"
                  class="size-4"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- VIEW 2: WORDS DIFFICULTY & MASTERY -->
      <div
        v-else-if="view === 'words'"
        class="rounded-[var(--card-radius)] ring ring-default overflow-x-auto bg-default"
      >
        <UEmpty
          v-if="!filteredWords.length"
          icon="i-lucide-search-x"
          :title="t('vocab.noMatch')"
          variant="naked"
        />
        <table
          v-else
          class="w-full text-sm min-w-[40rem]"
        >
          <thead>
            <tr class="text-left text-xs font-bold uppercase tracking-wide text-muted border-b border-default bg-elevated/40">
              <th class="p-3">
                {{ t('vocab.term') }}
              </th>
              <th class="p-3 min-w-52">
                {{ t('vocab.classMastery') }}
              </th>
              <th class="p-3 text-end">
                {{ t('game.accuracy') }}
              </th>
              <th class="p-3">
                {{ t('vocab.needsHelp') }}
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr
              v-for="w in filteredWords"
              :key="w.id"
              data-testid="deck-word-stat-row"
            >
              <td class="p-3 align-top">
                <div class="flex items-center gap-1">
                  <span class="font-bold text-highlighted">{{ w.term }}</span>
                  <UButton
                    icon="i-lucide-volume-2"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    :aria-label="t('game.listen')"
                    @click="say(w.term)"
                  />
                </div>
                <p class="text-xs text-muted line-clamp-1">
                  {{ w.definition }}
                </p>
              </td>
              <td class="p-3 align-top">
                <div class="flex flex-col gap-1">
                  <div class="flex h-2.5 w-full rounded-full bg-accented/70 overflow-hidden">
                    <div
                      class="h-full bg-success"
                      :style="{ width: segPct(w.known, w.totalStudents) }"
                    />
                    <div
                      class="h-full bg-primary"
                      :style="{ width: segPct(w.learning, w.totalStudents) }"
                    />
                    <div
                      class="h-full bg-error"
                      :style="{ width: segPct(w.struggling, w.totalStudents) }"
                    />
                  </div>
                  <div class="flex flex-wrap gap-x-2.5 text-[11px] tabular-nums">
                    <span class="text-success font-semibold">{{ w.known }} {{ t('vocab.statusKnown').toLowerCase() }}</span>
                    <span class="text-primary">{{ w.learning }} {{ t('vocab.statusLearning').toLowerCase() }}</span>
                    <span
                      v-if="w.struggling"
                      class="text-error font-semibold"
                    >{{ w.struggling }} {{ t('vocab.statusStruggling').toLowerCase() }}</span>
                    <span class="text-dimmed">{{ w.newCount }} {{ t('vocab.statusNew').toLowerCase() }}</span>
                  </div>
                </div>
              </td>
              <td
                class="p-3 align-top text-end font-bold tabular-nums"
                :class="accColor(w.accuracy)"
              >
                {{ w.accuracy == null ? '—' : `${w.accuracy}%` }}
                <p
                  v-if="w.totalCorrect + w.totalWrong"
                  class="text-[11px] font-normal text-dimmed"
                >
                  {{ w.totalCorrect }}✓ · {{ w.totalWrong }}✗
                </p>
              </td>
              <td class="p-3 align-top">
                <div
                  v-if="w.strugglingStudents.length"
                  class="flex flex-wrap gap-1"
                >
                  <UButton
                    v-for="st in w.strugglingStudents"
                    :key="st.id"
                    :label="st.name"
                    size="xs"
                    color="error"
                    variant="soft"
                    @click="openStudent(st.id, st.name)"
                  />
                </div>
                <span
                  v-else
                  class="text-xs text-dimmed"
                >—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- VIEW 3: STUDENT × WORD MASTERY MATRIX -->
      <div
        v-else
        class="flex flex-col gap-2.5"
        data-testid="deck-mastery-matrix"
      >
        <div class="flex flex-wrap items-center gap-3 text-xs text-muted">
          <span class="inline-flex items-center gap-1.5">
            <span class="size-3.5 rounded border bg-success/20 border-success/40" />
            {{ t('vocab.statusKnown') }} (4–5)
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="size-3.5 rounded border bg-primary/15 border-primary/30" />
            {{ t('vocab.statusLearning') }} (1–3)
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="size-3.5 rounded border bg-error/20 border-error/40" />
            {{ t('vocab.statusStruggling') }}
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="size-3.5 rounded border bg-elevated/70 border-default" />
            {{ t('vocab.statusNew') }}
          </span>
          <span class="ms-auto text-dimmed">{{ t('vocab.matrixHint') }}</span>
        </div>

        <div class="rounded-[var(--card-radius)] ring ring-default overflow-x-auto bg-default">
          <table class="w-full text-xs border-collapse">
            <thead>
              <tr class="border-b border-default bg-elevated/40 text-muted">
                <th class="sticky start-0 z-10 bg-elevated/95 backdrop-blur p-2.5 text-left font-bold min-w-44 border-e border-default">
                  {{ t('vocab.student') }}
                </th>
                <th class="p-2 text-center font-bold whitespace-nowrap border-e border-default">
                  {{ t('vocab.attemptsCol') }}
                </th>
                <th
                  v-for="w in matrixWords"
                  :key="w.id"
                  class="p-1.5 text-center font-semibold min-w-20 max-w-28"
                  :title="`${w.term} — ${w.definition}`"
                >
                  <span class="block truncate">{{ w.term }}</span>
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-default">
              <tr
                v-for="s in filteredStudents"
                :key="s.id"
                class="hover:bg-elevated/30"
              >
                <td
                  class="sticky start-0 z-10 bg-default/95 backdrop-blur p-2.5 border-e border-default cursor-pointer hover:text-primary"
                  @click="openStudent(s.id, s.name)"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-bold text-highlighted truncate">{{ s.name }}</span>
                    <span class="text-[11px] text-success font-semibold tabular-nums shrink-0">{{ s.masteryPct }}%</span>
                  </div>
                </td>
                <td class="p-2 text-center font-semibold tabular-nums border-e border-default text-muted">
                  {{ s.attempts }}
                </td>
                <td
                  v-for="w in matrixWords"
                  :key="`${s.id}-${w.id}`"
                  class="p-1 text-center"
                >
                  <UTooltip :text="cellTooltip(w, data.matrix[s.id]?.[w.id])">
                    <button
                      type="button"
                      class="w-full h-7 rounded-md border text-[11px] font-bold tabular-nums cursor-pointer transition-transform hover:scale-105"
                      :class="cellClass(data.matrix[s.id]?.[w.id]?.status)"
                      @click="openStudent(s.id, s.name)"
                    >
                      {{ data.matrix[s.id]?.[w.id] ? data.matrix[s.id]![w.id]!.box : '·' }}
                    </button>
                  </UTooltip>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>

    <VocabStudentStatsDrawer
      v-model:open="drawerOpen"
      :deck-id="deckId"
      :user-id="drawerStudent?.id ?? null"
      :student-name="drawerStudent?.name"
    />
  </div>
</template>
