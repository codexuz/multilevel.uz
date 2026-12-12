<script setup lang="ts">
/**
 * The XP leaderboard for every student on Mockmee: this week (from Monday, Tashkent) or all time.
 * The top three stand on a podium; my own place is pinned at the bottom when I am further down.
 */
interface Row { name: string, avatarUrl: string | null, xp: number, me: boolean }
interface Board { period: 'week' | 'all', top: Row[], me: { xp: number, rank: number | null, players: number } }

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { me: account } = useMe()
useSeoMeta({ title: () => t('board.title'), robots: 'noindex' })

const period = computed<'week' | 'all'>({
  get: () => (route.query.period === 'all' ? 'all' : 'week'),
  set: v => router.replace({ query: { ...route.query, period: v === 'all' ? 'all' : undefined } })
})
const periods = computed(() => [
  { label: t('board.week'), value: 'week', icon: 'i-lucide-calendar-days' },
  { label: t('board.all'), value: 'all', icon: 'i-lucide-infinity' }
])
const { data, status } = await useFetch<Board>('/api/me/leaderboard', { query: { period } })

const nameOf = (r: Row) => r.name || t('board.student')
const podium = computed(() => (data.value?.top ?? []).slice(0, 3))
const rest = computed(() => (data.value?.top ?? []).slice(3))
/** Podium order on screen: 2nd, 1st, 3rd. */
const podiumOrder = computed(() => [podium.value[1], podium.value[0], podium.value[2]].map((r, i) => (r ? { r, place: [2, 1, 3][i]! } : null)))
const meShown = computed(() => (data.value?.top ?? []).some(r => r.me))
const PLACE = {
  1: { ring: 'ring-xp', badge: 'bg-xp text-white', block: 'h-28 sm:h-32 bg-xp/15', size: 'size-16 sm:size-20' },
  2: { ring: 'ring-accented', badge: 'bg-accented text-highlighted', block: 'h-20 sm:h-24 bg-elevated', size: 'size-14 sm:size-16' },
  3: { ring: 'ring-flame/60', badge: 'bg-flame/70 text-white', block: 'h-16 sm:h-20 bg-flame/10', size: 'size-14 sm:size-16' }
} as const
</script>

<template>
  <AppPage
    :title="t('board.title')"
    icon="i-lucide-trophy"
  >
    <div class="flex flex-col gap-5 w-full max-w-2xl mx-auto pb-24 lg:pb-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-sm text-muted max-w-md">
          {{ period === 'week' ? t('board.weekText') : t('board.allText') }}
        </p>
        <UTabs
          v-model="period"
          :items="periods"
          :content="false"
          size="sm"
          class="w-full sm:w-72"
          data-testid="board-period"
        />
      </div>

      <USkeleton
        v-if="status === 'pending' && !data"
        class="h-72 rounded-[var(--card-radius)]"
      />

      <UEmpty
        v-else-if="!data?.top.length"
        icon="i-lucide-trophy"
        :title="t('board.empty')"
        :description="t('board.emptyText')"
      />

      <template v-else>
        <!-- Podium: 2nd, 1st, 3rd -->
        <div
          class="grid grid-cols-3 items-end gap-2 sm:gap-4 pt-4"
          data-testid="board-podium"
        >
          <div
            v-for="(p, i) in podiumOrder"
            :key="i"
            class="flex flex-col items-center gap-2 min-w-0"
          >
            <template v-if="p">
              <div class="relative">
                <UAvatar
                  :src="p.r.avatarUrl ?? undefined"
                  :alt="nameOf(p.r)"
                  :class="[PLACE[p.place as 1 | 2 | 3].size, 'ring-4', PLACE[p.place as 1 | 2 | 3].ring]"
                  :ui="{ fallback: 'text-lg font-extrabold' }"
                />
                <span
                  class="absolute -bottom-2 left-1/2 -translate-x-1/2 grid place-items-center size-7 rounded-full text-sm font-extrabold ring-2 ring-default"
                  :class="PLACE[p.place as 1 | 2 | 3].badge"
                >{{ p.place }}</span>
                <UIcon
                  v-if="p.place === 1"
                  name="i-lucide-crown"
                  class="absolute -top-6 left-1/2 -translate-x-1/2 size-6 text-xp"
                />
              </div>
              <p
                class="mt-1 text-sm font-extrabold truncate max-w-full"
                :class="p.r.me ? 'text-primary' : 'text-highlighted'"
              >
                {{ nameOf(p.r) }}
              </p>
              <p class="inline-flex items-center gap-0.5 text-sm font-extrabold text-xp tabular-nums">
                <UIcon
                  name="i-lucide-zap"
                  class="size-4"
                />{{ p.r.xp.toLocaleString() }}
              </p>
              <div
                class="w-full rounded-t-xl"
                :class="PLACE[p.place as 1 | 2 | 3].block"
              />
            </template>
          </div>
        </div>

        <!-- Everyone else -->
        <ol
          v-if="rest.length"
          class="rounded-[var(--card-radius)] ring-2 ring-default divide-y divide-default overflow-hidden bg-default"
          data-testid="board-list"
        >
          <li
            v-for="(r, i) in rest"
            :key="i"
            class="flex items-center gap-3 px-4 py-2.5"
            :class="r.me ? 'bg-primary/10' : ''"
          >
            <span class="w-7 text-center text-sm font-extrabold text-muted tabular-nums shrink-0">{{ i + 4 }}</span>
            <UAvatar
              :src="r.avatarUrl ?? undefined"
              :alt="nameOf(r)"
              size="sm"
            />
            <span class="font-bold text-highlighted truncate flex-1">{{ nameOf(r) }}<span
              v-if="r.me"
              class="text-primary"
            > · {{ t('groups.you') }}</span></span>
            <span class="inline-flex items-center gap-0.5 font-extrabold tabular-nums text-xp">
              <UIcon
                name="i-lucide-zap"
                class="size-4"
              />{{ r.xp.toLocaleString() }}
            </span>
          </li>
        </ol>
      </template>

      <!-- My place, when I am not on the board above -->
      <div
        v-if="data && !meShown"
        class="sticky bottom-20 lg:bottom-4 z-10 rounded-[var(--card-radius)] ring-2 ring-primary/40 bg-default shadow-lg flex items-center gap-3 px-4 py-3"
        data-testid="board-me"
      >
        <span class="min-w-7 text-center text-sm font-extrabold text-primary tabular-nums shrink-0">{{ data.me.rank ?? '–' }}</span>
        <UAvatar
          :src="account?.avatarUrl ?? undefined"
          :alt="account?.name ?? ''"
          size="sm"
        />
        <div class="min-w-0 flex-1">
          <p class="font-bold text-highlighted truncate">
            {{ t('board.you') }}
          </p>
          <p class="text-xs text-muted truncate">
            {{ data.me.rank ? t('board.yourPlace', { rank: data.me.rank, players: data.me.players }) : t('board.notYet') }}
          </p>
        </div>
        <span class="inline-flex items-center gap-0.5 font-extrabold tabular-nums text-xp">
          <UIcon
            name="i-lucide-zap"
            class="size-4"
          />{{ data.me.xp.toLocaleString() }}
        </span>
      </div>
    </div>
  </AppPage>
</template>
