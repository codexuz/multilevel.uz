<script setup lang="ts">
import { downloadBlob } from '~/services/http'

/**
 * A class's vocabulary for its teacher: one row per student, ranked by this week's XP, with their
 * round attempts, mastery breakdown in each deck set to the class, accuracy, last played, CSV
 * export, and click-to-inspect word & attempt drilldown.
 */
const props = defineProps<{ groupId: string }>()
const { t } = useI18n()
const toast = useToast()

interface DeckCell {
  deckId: string
  known: number
  learning: number
  struggling: number
  newCount: number
  seen: number
  total: number
  attempts: number
  accuracy: number | null
  lastAt: string | null
}
interface Row {
  id: string
  name: string
  avatarUrl: string | null
  decks: DeckCell[]
  known: number
  learning: number
  struggling: number
  attempts: number
  accuracy: number | null
  lastAt: string | null
  weekXp: number
}
const { data, status } = await useFetch<{ decks: { id: string, title: string, level: string | null, cards: number }[], students: Row[] }>(() => `/api/groups/${props.groupId}/vocab`, { lazy: true })

const drawerOpen = ref(false)
const selectedStudent = ref<{ id: string, name: string, deckId: string | null } | null>(null)
function inspectStudent(s: Row, deckId: string | null = null) {
  selectedStudent.value = { id: s.id, name: s.name, deckId }
  drawerOpen.value = true
}

const segPct = (n: number, total: number) => (total ? `${Math.round(n / total * 100)}%` : '0%')
const accColor = (a: number | null) => (a == null ? 'text-dimmed' : a >= 80 ? 'text-success' : a >= 60 ? 'text-warning' : 'text-error')
const medal = (i: number, xp: number) => (xp > 0 && i < 3 ? ['bg-xp text-white', 'bg-accented text-highlighted', 'bg-flame/70 text-white'][i] : 'text-muted')
const when = (d: string | null) => (d ? relativeTime(d) : '—')
const exportingCsv = ref(false)
async function exportCsv() {
  if (exportingCsv.value) return
  exportingCsv.value = true
  try {
    await downloadBlob(`/api/groups/${props.groupId}/vocab.csv`)
  } catch (e) {
    toast.add({ title: t('res.notLoaded'), description: errorMessage(e), color: 'error' })
  } finally {
    exportingCsv.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex flex-wrap items-center gap-2">
      <p class="text-sm text-muted me-auto">
        {{ t('vocab.classIntro') }}
      </p>
      <UButton
        v-if="data?.decks.length && data?.students.length"
        type="button"
        :label="t('vocab.exportCsv')"
        icon="i-lucide-download"
        color="neutral"
        variant="outline"
        size="sm"
        :loading="exportingCsv"
        data-testid="class-vocab-export"
        @click="exportCsv"
      />
      <UButton
        to="/teacher/library?kind=DECK"
        :label="t('vocab.manageDecks')"
        icon="i-lucide-layers"
        color="neutral"
        variant="outline"
        size="sm"
      />
    </div>

    <USkeleton
      v-if="status === 'pending' && !data"
      class="h-48 rounded-[var(--card-radius)]"
    />
    <UEmpty
      v-else-if="data && !data.decks.length"
      icon="i-lucide-layers"
      :title="t('vocab.classNoDecks')"
      :description="t('vocab.classNoDecksText')"
      :actions="[{ label: t('vocab.manageDecks'), to: '/teacher/library?kind=DECK', icon: 'i-lucide-layers' }]"
    />
    <UEmpty
      v-else-if="data && !data.students.length"
      icon="i-lucide-user-plus"
      :title="t('centre.noStudents')"
      :description="t('centre.noStudentsText')"
    />
    <div
      v-else-if="data"
      class="rounded-[var(--card-radius)] ring-2 ring-default overflow-x-auto bg-default"
      data-testid="class-vocab"
    >
      <table class="w-full text-sm min-w-[46rem]">
        <thead>
          <tr class="text-left text-xs font-extrabold uppercase tracking-wide text-muted border-b-2 border-default">
            <th class="p-3 w-10">
              #
            </th>
            <th class="p-3">
              {{ t('vocab.student') }}
            </th>
            <th class="p-3 text-end whitespace-nowrap">
              {{ t('vocab.weekXp') }}
            </th>
            <th class="p-3 text-end whitespace-nowrap">
              {{ t('vocab.attemptsCol') }}
            </th>
            <th
              v-for="d in data.decks"
              :key="d.id"
              class="p-3 min-w-40"
            >
              <NuxtLink
                :to="{ path: `/teacher/vocabulary/${d.id}`, query: { tab: 'stats' } }"
                class="hover:text-highlighted normal-case tracking-normal text-sm font-bold line-clamp-1"
                :title="d.title"
              >{{ d.title }}</NuxtLink>
              <span class="normal-case tracking-normal font-semibold text-dimmed">{{ t('vocab.cardCount', { n: d.cards }, d.cards) }}</span>
            </th>
            <th class="p-3 text-end">
              {{ t('game.accuracy') }}
            </th>
            <th class="p-3 whitespace-nowrap">
              {{ t('vocab.lastPlayed') }}
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-default">
          <tr
            v-for="(s, i) in data.students"
            :key="s.id"
            class="hover:bg-elevated/30 transition-colors"
            data-testid="class-vocab-row"
          >
            <td class="p-3">
              <span
                class="grid place-items-center size-7 rounded-full text-xs font-extrabold tabular-nums"
                :class="medal(i, s.weekXp)"
              >{{ i + 1 }}</span>
            </td>
            <td class="p-3">
              <button
                type="button"
                class="flex items-center gap-2 min-w-0 text-left group cursor-pointer"
                :title="t('vocab.inspectStudent')"
                data-testid="class-vocab-student-btn"
                @click="inspectStudent(s, null)"
              >
                <UAvatar
                  :src="s.avatarUrl ?? undefined"
                  :alt="s.name"
                  size="sm"
                />
                <span class="font-bold text-highlighted group-hover:text-primary truncate transition-colors">{{ s.name }}</span>
                <UBadge
                  v-if="s.struggling"
                  :label="`${s.struggling}!`"
                  color="error"
                  variant="soft"
                  size="xs"
                  :title="t('vocab.strugglingCount', { n: s.struggling })"
                />
              </button>
            </td>
            <td class="p-3 text-end">
              <span
                class="inline-flex items-center gap-0.5 font-extrabold tabular-nums"
                :class="s.weekXp ? 'text-xp' : 'text-dimmed'"
              >
                <UIcon
                  name="i-lucide-zap"
                  class="size-4"
                />{{ s.weekXp }}
              </span>
            </td>
            <td class="p-3 text-end tabular-nums">
              <UBadge
                :label="String(s.attempts)"
                :color="s.attempts ? 'primary' : 'neutral'"
                variant="subtle"
                size="sm"
              />
            </td>
            <td
              v-for="c in s.decks"
              :key="c.deckId"
              class="p-2"
            >
              <button
                type="button"
                class="w-full rounded-lg p-1.5 hover:bg-elevated/80 transition-colors cursor-pointer text-left flex flex-col gap-1"
                :title="t('vocab.cellTitleFull', { known: c.known, learning: c.learning, struggling: c.struggling, total: c.total, attempts: c.attempts })"
                data-testid="class-vocab-cell-btn"
                @click="inspectStudent(s, c.deckId)"
              >
                <div class="flex items-center gap-2">
                  <!-- Known (green), Learning (primary), Struggling (red) over total cards. -->
                  <div class="flex h-2.5 flex-1 rounded-full bg-accented/70 overflow-hidden min-w-12">
                    <div
                      class="h-full bg-correct"
                      :style="{ width: segPct(c.known, c.total) }"
                    />
                    <div
                      class="h-full bg-primary/70"
                      :style="{ width: segPct(c.learning, c.total) }"
                    />
                    <div
                      class="h-full bg-error"
                      :style="{ width: segPct(c.struggling, c.total) }"
                    />
                  </div>
                  <span
                    class="text-xs font-bold tabular-nums whitespace-nowrap"
                    :class="c.seen ? 'text-toned' : 'text-dimmed'"
                  >{{ c.known }}/{{ c.total }}</span>
                </div>
                <div class="flex items-center justify-between gap-1 text-[11px] tabular-nums text-dimmed">
                  <span>{{ c.attempts ? t('vocab.attemptsShort', { n: c.attempts }) : '—' }}</span>
                  <span
                    v-if="c.struggling"
                    class="text-error font-semibold"
                  >{{ c.struggling }} {{ t('vocab.statusStruggling').toLowerCase() }}</span>
                  <span
                    v-else-if="c.accuracy != null"
                    :class="accColor(c.accuracy)"
                  >{{ c.accuracy }}%</span>
                </div>
              </button>
            </td>
            <td
              class="p-3 text-end font-bold tabular-nums"
              :class="accColor(s.accuracy)"
            >
              {{ s.accuracy == null ? '—' : `${s.accuracy}%` }}
            </td>
            <td class="p-3 text-muted whitespace-nowrap">
              {{ when(s.lastAt) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p
      v-if="data?.decks.length && data?.students.length"
      class="text-xs text-dimmed"
    >
      {{ t('vocab.classDrilldownHint') }}
    </p>

    <VocabStudentStatsDrawer
      v-model:open="drawerOpen"
      :group-id="groupId"
      :deck-id="selectedStudent?.deckId ?? null"
      :user-id="selectedStudent?.id ?? null"
      :student-name="selectedStudent?.name"
    />
  </div>
</template>
