<script setup lang="ts">
import type { LiveWordStat } from '#shared/utils/vocab-live'

/** A group's live games played in class mode: when, which deck, the class's accuracy, and each student's result. */
const props = defineProps<{ groupId: string }>()
const { t } = useI18n()

interface Game {
  id: string
  mode: string
  deckTitle: string
  playerCount: number
  finishedAt: string | null
  averageAccuracy: number | null
  players: Array<{ rank: number, name: string, team: string | null, score: number, correct: number, wrong: number, accuracy: number }>
  hardestWords: LiveWordStat[]
}
const { data } = await useFetch<{ games: Game[] }>(() => `/api/groups/${props.groupId}/live-games`, { default: () => ({ games: [] }) })
const open = ref<string | null>(null)
const modeLabel = (m: string) => (m === 'RELAY' ? t('vocabLive.modeRelay') : m === 'TEAM_BATTLE' ? t('vocabLive.modeTeamBattle') : t('vocabLive.modeClassic'))
</script>

<template>
  <section
    v-if="data.games.length"
    class="flex flex-col gap-2"
    data-testid="class-live-games"
  >
    <h3 class="text-sm font-extrabold text-highlighted flex items-center gap-2">
      <UIcon
        name="i-lucide-radio"
        class="size-4 text-primary"
      />{{ t('vocabLive.classGames') }}
    </h3>
    <div class="rounded-xl ring ring-default divide-y divide-default overflow-hidden">
      <div
        v-for="g in data.games"
        :key="g.id"
      >
        <button
          type="button"
          class="w-full text-left flex items-center gap-3 px-4 py-3 hover:bg-muted transition-colors"
          @click="open = open === g.id ? null : g.id"
        >
          <UIcon
            :name="open === g.id ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
            class="size-4 text-dimmed shrink-0"
          />
          <div class="flex-1 min-w-0">
            <p class="font-medium text-highlighted truncate">
              {{ g.deckTitle }}
            </p>
            <p class="text-xs text-muted">
              {{ modeLabel(g.mode) }} · {{ g.finishedAt ? formatDate(g.finishedAt, true) : '' }} · {{ t('vocabLive.playersN', { n: g.playerCount }) }}
            </p>
          </div>
          <span
            v-if="g.averageAccuracy != null"
            class="text-sm font-bold tabular-nums"
          >{{ g.averageAccuracy }}%</span>
          <UButton
            :to="`/api/vocab/live/games/${g.id}/results.csv`"
            external
            download
            icon="i-lucide-download"
            size="xs"
            color="neutral"
            variant="ghost"
            :aria-label="t('vocabLive.downloadCsv')"
            @click.stop
          />
        </button>
        <div
          v-if="open === g.id"
          class="px-4 pb-4 flex flex-col gap-3"
        >
          <table class="w-full text-sm">
            <thead class="text-xs text-muted text-left">
              <tr>
                <th class="py-1 w-10">
                  #
                </th>
                <th class="py-1">
                  {{ t('vocabLive.student') }}
                </th>
                <th class="py-1 text-end">
                  {{ t('vocabLive.score') }}
                </th>
                <th class="py-1 text-end">
                  {{ t('vocabLive.accuracy') }}
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-default">
              <tr
                v-for="p in g.players"
                :key="p.rank"
              >
                <td class="py-1.5 font-mono text-muted">
                  {{ p.rank }}
                </td>
                <td class="py-1.5 text-highlighted">
                  {{ p.name }}<span
                    v-if="p.team"
                    class="text-muted text-xs"
                  > · {{ p.team }}</span>
                </td>
                <td class="py-1.5 text-end font-mono">
                  {{ p.score }}
                </td>
                <td
                  class="py-1.5 text-end font-bold tabular-nums"
                  :class="p.accuracy < 50 ? 'text-error' : p.accuracy < 80 ? 'text-warning' : 'text-success'"
                >
                  {{ p.accuracy }}%
                </td>
              </tr>
            </tbody>
          </table>
          <div
            v-if="g.hardestWords.length"
            class="flex flex-wrap gap-1.5"
          >
            <span class="text-xs font-bold text-muted me-1">{{ t('vocabLive.hardestWords') }}:</span>
            <UBadge
              v-for="w in g.hardestWords"
              :key="w.cardId"
              :label="`${w.term} · ${w.accuracy}%`"
              color="neutral"
              variant="subtle"
              size="sm"
            />
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
