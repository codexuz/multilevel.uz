<script setup lang="ts">
/**
 * The XP leaderboard for every student on Mockmee: this week (from Monday, Tashkent) or all time.
 * At the top, where I stand: my place, my XP and how far it is to the next place up (or my lead),
 * and when the week starts again. Below, the ranked table: the first three with a quiet medal
 * tint, each row's XP as a share of the leader's. My row is marked, and pinned at the bottom
 * when I am further down than the table goes.
 */
interface Row { name: string, avatarUrl: string | null, xp: number, me: boolean }
interface Me { xp: number, rank: number | null, players: number, toNext: number | null, lead: number | null }
interface Board { period: 'week' | 'all', top: Row[], me: Me }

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
  { label: t('board.week'), value: 'week' },
  { label: t('board.all'), value: 'all' }
])
const { data, status } = await useFetch<Board>('/api/me/leaderboard', { query: { period } })

const nameOf = (r: Row) => r.name || t('board.student')
const rows = computed(() => data.value?.top ?? [])
const leader = computed(() => Math.max(1, rows.value[0]?.xp ?? 1))
const meShown = computed(() => rows.value.some(r => r.me))
const n = (v: number) => v.toLocaleString()

/** The first three: a numeral on a quiet medal tint (gold, silver, bronze). */
const MEDAL: Record<number, string> = {
  1: 'bg-amber-100 text-amber-800 ring-amber-300/70 dark:bg-amber-400/15 dark:text-amber-300 dark:ring-amber-400/30',
  2: 'bg-slate-100 text-slate-700 ring-slate-300/80 dark:bg-slate-400/15 dark:text-slate-200 dark:ring-slate-400/30',
  3: 'bg-orange-100 text-orange-800 ring-orange-300/70 dark:bg-orange-400/15 dark:text-orange-300 dark:ring-orange-400/30'
}

/** What my place means: the XP to the next place up, my lead at the top, or how to get on. */
const standing = computed(() => {
  const m = data.value?.me
  if (!m?.rank) return t('board.notYet')
  if (m.rank === 1) return m.lead ? t('board.lead', { xp: n(m.lead) }) : t('board.first')
  return m.toNext ? t('board.toNext', { xp: n(m.toNext) }) : ''
})
/** How far I am along from the player below me to the player above (all the way when I am first). */
const towardNext = computed(() => {
  const m = data.value?.me
  if (!m?.rank) return 0
  if (m.rank === 1 || !m.toNext) return 1
  const from = m.lead ?? m.xp
  return from / Math.max(1, from + m.toNext - 1)
})

// The week starts again on Monday at midnight in Tashkent (UTC+5).
const now = ref(Date.now())
let tick: ReturnType<typeof setInterval> | undefined
onMounted(() => (tick = setInterval(() => (now.value = Date.now()), 60_000)))
onBeforeUnmount(() => clearInterval(tick))
const resetsIn = computed(() => {
  const tk = new Date(now.value + 5 * 3600_000)
  const days = (8 - tk.getUTCDay()) % 7 || 7
  const next = Date.UTC(tk.getUTCFullYear(), tk.getUTCMonth(), tk.getUTCDate() + days) - 5 * 3600_000
  const mins = Math.max(0, Math.round((next - now.value) / 60_000))
  const d = Math.floor(mins / 1440)
  const h = Math.floor((mins % 1440) / 60)
  return d ? t('board.days', { d, h }) : t('board.hours', { h, m: mins % 60 })
})
</script>

<template>
  <AppPage
    :title="t('board.title')"
    icon="i-lucide-trophy"
  >
    <div class="flex flex-col gap-4 w-full max-w-3xl mx-auto pb-24 lg:pb-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <UTabs
          v-model="period"
          :items="periods"
          :content="false"
          size="sm"
          class="w-full sm:w-64"
          data-testid="board-period"
        />
        <p
          v-if="period === 'week'"
          class="inline-flex items-center gap-1.5 text-sm text-muted"
          data-testid="board-resets"
        >
          <UIcon
            name="i-lucide-timer"
            class="size-4"
          />
          {{ t('board.resetsIn', { time: resetsIn }) }}
        </p>
      </div>

      <!-- Where I stand -->
      <section
        v-if="data"
        class="rounded-[var(--card-radius)] ring-1 ring-default bg-default p-4 sm:p-5 grid gap-4 sm:grid-cols-[auto_1fr] sm:items-center sm:gap-6"
        data-testid="board-standing"
      >
        <div class="flex items-center gap-3">
          <UAvatar
            :src="account?.avatarUrl ?? undefined"
            :alt="account?.name ?? ''"
            size="lg"
          />
          <div>
            <p class="text-xs font-semibold uppercase tracking-wide text-muted">
              {{ t('board.place') }}
            </p>
            <p class="flex items-baseline gap-1.5 tabular-nums">
              <span class="text-3xl font-extrabold text-highlighted leading-none">{{ data.me.rank ? `#${data.me.rank}` : '–' }}</span>
              <span
                v-if="data.me.players"
                class="text-sm text-muted"
              >{{ t('board.ofPlayers', { n: n(data.me.players) }, data.me.players) }}</span>
            </p>
          </div>
        </div>
        <div class="flex flex-col gap-2 min-w-0">
          <div class="flex items-baseline justify-between gap-3">
            <p class="text-sm font-semibold text-highlighted truncate">
              {{ standing }}
            </p>
            <p class="shrink-0 inline-flex items-center gap-1 text-sm font-bold tabular-nums text-highlighted">
              <UIcon
                name="i-lucide-zap"
                class="size-4 text-xp"
              />{{ n(data.me.xp) }} XP
            </p>
          </div>
          <div
            class="h-1.5 rounded-full bg-accented/60 overflow-hidden"
            role="progressbar"
            :aria-valuenow="Math.round(towardNext * 100)"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-label="standing"
          >
            <div
              class="h-full rounded-full bg-primary transition-[width] duration-500"
              :style="{ width: `${Math.round(towardNext * 100)}%` }"
            />
          </div>
        </div>
      </section>

      <USkeleton
        v-if="status === 'pending' && !data"
        class="h-96 rounded-[var(--card-radius)]"
      />

      <UEmpty
        v-else-if="!rows.length"
        icon="i-lucide-trophy"
        :title="t('board.empty')"
        :description="t('board.emptyText')"
      />

      <!-- The table -->
      <div
        v-else
        class="rounded-[var(--card-radius)] ring-1 ring-default bg-default overflow-hidden"
      >
        <div class="grid grid-cols-[2.5rem_1fr_auto] sm:grid-cols-[2.5rem_1fr_10rem_6rem] items-center gap-3 px-4 py-2 border-b border-default text-xs font-semibold uppercase tracking-wide text-muted">
          <span class="text-center">{{ t('board.colPlace') }}</span>
          <span>{{ t('board.colStudent') }}</span>
          <span
            class="hidden sm:block"
            aria-hidden="true"
          />
          <span class="text-end">{{ period === 'week' ? t('board.colWeek') : t('board.colAll') }}</span>
        </div>
        <ol
          class="divide-y divide-default"
          data-testid="board-list"
        >
          <li
            v-for="(r, i) in rows"
            :key="i"
            class="relative grid grid-cols-[2.5rem_1fr_auto] sm:grid-cols-[2.5rem_1fr_10rem_6rem] items-center gap-3 px-4 py-2.5"
            :class="r.me ? 'bg-primary/[0.06]' : ''"
            :aria-current="r.me ? 'true' : undefined"
          >
            <span
              v-if="r.me"
              class="absolute inset-y-0 start-0 w-0.5 bg-primary"
              aria-hidden="true"
            />
            <span
              class="mx-auto grid place-items-center size-7 rounded-full text-sm font-bold tabular-nums"
              :class="MEDAL[i + 1] ? ['ring-1', MEDAL[i + 1]] : 'text-muted'"
            >{{ i + 1 }}</span>
            <span class="flex items-center gap-3 min-w-0">
              <UAvatar
                :src="r.avatarUrl ?? undefined"
                :alt="nameOf(r)"
                size="sm"
              />
              <span class="truncate font-semibold text-highlighted">{{ nameOf(r) }}</span>
              <UBadge
                v-if="r.me"
                :label="t('board.you')"
                color="primary"
                variant="subtle"
                size="sm"
                class="shrink-0"
              />
            </span>
            <span
              class="hidden sm:block h-1 rounded-full bg-accented/50 overflow-hidden"
              aria-hidden="true"
            >
              <span
                class="block h-full rounded-full"
                :class="r.me ? 'bg-primary' : 'bg-inverted/25'"
                :style="{ width: `${Math.max(2, Math.round((r.xp / leader) * 100))}%` }"
              />
            </span>
            <span class="text-end font-bold tabular-nums text-highlighted">{{ n(r.xp) }}</span>
          </li>
        </ol>
      </div>

      <!-- My row, when I am further down than the table goes -->
      <div
        v-if="data && rows.length && !meShown"
        class="sticky bottom-20 lg:bottom-4 z-10 grid grid-cols-[2.5rem_1fr_auto] items-center gap-3 px-4 py-2.5 rounded-[var(--card-radius)] ring-1 ring-primary/40 bg-default shadow-lg"
        data-testid="board-me"
      >
        <span class="text-center text-sm font-bold tabular-nums text-primary">{{ data.me.rank ?? '–' }}</span>
        <span class="flex items-center gap-3 min-w-0">
          <UAvatar
            :src="account?.avatarUrl ?? undefined"
            :alt="account?.name ?? ''"
            size="sm"
          />
          <span class="truncate font-semibold text-highlighted">{{ t('board.you') }}</span>
        </span>
        <span class="text-end font-bold tabular-nums text-highlighted">{{ n(data.me.xp) }}</span>
      </div>

      <p class="text-xs text-muted">
        {{ period === 'week' ? t('board.weekText') : t('board.allText') }}
      </p>
    </div>
  </AppPage>
</template>
