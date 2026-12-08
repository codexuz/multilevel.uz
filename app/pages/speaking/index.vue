<script setup lang="ts">
import QuickMatchModal from '~/components/speaking/QuickMatchModal.vue'
import CreateRoomModal from '~/components/speaking/CreateRoomModal.vue'

/**
 * Live Speaking: students practise speaking with each other, no teacher needed. Find a partner
 * (Quick Match), open or join a small voice room, or answer the Daily Topic. The page keeps itself up
 * to date (rooms opening and filling, who is online) over an event stream.
 */
const { t } = useI18n()
useSeoMeta({ title: () => t('arena.title') })

interface LiveRoom {
  id: string
  title: string
  category: string
  level: string
  format: string
  maxMembers: number
  durationMinutes: number
  status: string
  locked: boolean
  endsAt: string | null
  topicTitle: string | null
  count: number
}
interface Lobby {
  me: { id: string, name: string, level: string, guidelines: boolean, bannedUntil: string | null, sessions: number, minutes: number, rating: number | null, ratings: number, streak: number }
  online: number
  rooms: LiveRoom[]
  top: { id: string, name: string, level: string, xp: number }[]
  room: { id: string, title: string, kind: string, status: string } | null
  queue: { state: string } & Record<string, unknown>
  daily: { day: string, topic: { title: string, prompt: string, category: string } | null, answered: boolean, shared: number }
}

const { data, refresh } = await useFetch<Lobby>('/api/speaking')
const arena = useArena()
const overlay = useOverlay()
const matchModal = overlay.create(QuickMatchModal)
const createModal = overlay.create(CreateRoomModal)
const router = useRouter()
const levelFilter = ref<string>('ALL')

const online = ref(0)
const rooms = ref<LiveRoom[]>([])
watch(data, (d) => {
  if (!d) return
  online.value = d.online
  rooms.value = d.rooms
}, { immediate: true })

let source: EventSource | null = null
const now = ref(Date.now())
let clock: ReturnType<typeof setInterval> | null = null
onMounted(() => {
  source = new EventSource('/api/speaking/stream')
  source.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.type === 'lobby') {
      online.value = Math.max(1, m.online)
      rooms.value = m.rooms
    }
  }
  clock = setInterval(() => (now.value = Date.now()), 15_000)
  if (data.value?.queue.state === 'SEARCHING' || data.value?.queue.state === 'PROPOSED') quickMatch(data.value.queue as any)
})
onBeforeUnmount(() => {
  source?.close()
  if (clock) clearInterval(clock)
})

const banned = computed(() => data.value?.me.bannedUntil)
async function quickMatch(resume?: any) {
  if (!(await arena.ensureGuidelines(data.value?.me.guidelines))) return
  const roomId = await matchModal.open({ resume: resume ?? null }).result
  if (roomId) router.push(`/speaking/rooms/${roomId}`)
}
async function createRoom() {
  if (!(await arena.ensureGuidelines(data.value?.me.guidelines))) return
  const roomId = await createModal.open({ level: data.value?.me.level ?? 'B1' }).result
  if (roomId) router.push(`/speaking/rooms/${roomId}`)
}
async function join(room: LiveRoom) {
  if (!(await arena.ensureGuidelines(data.value?.me.guidelines))) return
  router.push(`/speaking/rooms/${room.id}`)
}

const shown = computed(() => rooms.value.filter(r => levelFilter.value === 'ALL' || r.level === levelFilter.value))
const minutesLeft = (r: LiveRoom) => (r.endsAt ? Math.max(0, Math.ceil((new Date(r.endsAt).getTime() - now.value) / 60_000)) : null)
const levelItems = computed(() => [{ label: t('arena.allLevels'), value: 'ALL' }, ...ARENA_LEVELS.map(l => ({ label: l, value: l }))])
const medal = (i: number) => ['🥇', '🥈', '🥉'][i] ?? String(i + 1)
</script>

<template>
  <AppPage
    :title="t('arena.title')"
    icon="i-lucide-audio-lines"
    wide
  >
    <div
      v-if="data"
      class="flex flex-col gap-6 w-full max-w-7xl"
    >
      <!-- Header -->
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-2xl sm:text-3xl font-bold text-highlighted">
            {{ t('arena.heading') }}
          </h1>
          <p class="text-muted mt-1">
            {{ t('arena.subheading') }}
          </p>
        </div>
        <ClientOnly>
          <div
            class="flex items-center gap-2 rounded-full bg-success/10 text-success px-3.5 py-1.5 text-sm font-semibold"
            data-testid="arena-online"
          >
            <span class="relative flex size-2.5">
              <span class="absolute inline-flex size-full rounded-full bg-success opacity-60 animate-ping" />
              <span class="relative inline-flex size-2.5 rounded-full bg-success" />
            </span>
            {{ t('arena.online', { n: online }) }}
          </div>
        </ClientOnly>
      </div>

      <UAlert
        v-if="banned"
        color="error"
        variant="subtle"
        icon="i-lucide-ban"
        :title="t('arena.bannedTitle')"
        :description="t('arena.bannedUntil', { when: localeDate(banned, intlLocale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) })"
      />
      <UAlert
        v-if="data.room"
        color="primary"
        variant="soft"
        icon="i-lucide-radio"
        :title="t('arena.inRoom', { title: data.room.title })"
        :actions="[{ label: t('arena.rejoin'), to: `/speaking/rooms/${data.room.id}`, color: 'primary', variant: 'solid', icon: 'i-lucide-log-in' }]"
      />

      <!-- Stats -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile
          :label="t('arena.sessions')"
          :value="data.me.sessions"
          icon="i-lucide-messages-square"
          color="primary"
        />
        <StatTile
          :label="t('arena.minutesSpoken')"
          :value="data.me.minutes"
          icon="i-lucide-timer"
          color="info"
        />
        <StatTile
          :label="t('arena.streak')"
          :value="t('arena.days', { n: data.me.streak }, data.me.streak)"
          icon="i-lucide-flame"
          color="warning"
        />
        <StatTile
          :label="t('arena.rating')"
          :value="data.me.rating != null ? `${data.me.rating} ★` : '—'"
          :hint="data.me.ratings ? t('arena.ratings', { n: data.me.ratings }, data.me.ratings) : undefined"
          icon="i-lucide-star"
          color="success"
        />
      </div>

      <!-- Actions -->
      <div class="grid md:grid-cols-3 gap-4">
        <button
          type="button"
          class="group text-left rounded-2xl p-5 sm:p-6 text-white bg-gradient-to-br from-primary-500 to-primary-700 flex flex-col gap-3 shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition disabled:opacity-60"
          :disabled="!!banned"
          data-testid="arena-quick-match"
          @click="quickMatch()"
        >
          <span class="size-12 rounded-xl bg-white/15 grid place-items-center">
            <UIcon
              name="i-lucide-zap"
              class="size-6"
            />
          </span>
          <span class="text-xl font-bold">{{ t('arena.findPartner') }}</span>
          <span class="text-sm text-white/85">{{ t('arena.findPartnerText') }}</span>
          <span class="mt-auto inline-flex items-center gap-1 text-sm font-semibold">{{ t('arena.start') }}
            <UIcon
              name="i-lucide-arrow-right"
              class="size-4 group-hover:translate-x-0.5 transition-transform"
            />
          </span>
        </button>
        <button
          type="button"
          class="group text-left rounded-2xl p-5 sm:p-6 ring ring-default bg-default hover:ring-primary/50 hover:bg-elevated/30 flex flex-col gap-3 transition disabled:opacity-60"
          :disabled="!!banned"
          data-testid="arena-create"
          @click="createRoom"
        >
          <span class="size-12 rounded-xl bg-info/10 text-info grid place-items-center">
            <UIcon
              name="i-lucide-door-open"
              class="size-6"
            />
          </span>
          <span class="text-xl font-bold text-highlighted">{{ t('arena.createRoom') }}</span>
          <span class="text-sm text-muted">{{ t('arena.createRoomText') }}</span>
          <span class="mt-auto inline-flex items-center gap-1 text-sm font-semibold text-info">{{ t('arena.open') }}
            <UIcon
              name="i-lucide-arrow-right"
              class="size-4 group-hover:translate-x-0.5 transition-transform"
            />
          </span>
        </button>
        <NuxtLink
          to="/speaking/daily"
          class="group rounded-2xl p-5 sm:p-6 ring ring-default bg-default hover:ring-warning/50 hover:bg-elevated/30 flex flex-col gap-3 transition"
          data-testid="arena-daily"
        >
          <span class="flex items-center justify-between">
            <span class="size-12 rounded-xl bg-warning/10 text-warning grid place-items-center">
              <UIcon
                name="i-lucide-calendar-heart"
                class="size-6"
              />
            </span>
            <UBadge
              v-if="data.daily.answered"
              :label="t('arena.done')"
              color="success"
              variant="subtle"
              icon="i-lucide-check"
            />
          </span>
          <span class="text-xl font-bold text-highlighted">{{ t('arena.dailyTopic') }}</span>
          <span class="text-sm text-muted line-clamp-2">“{{ data.daily.topic?.prompt }}”</span>
          <span class="mt-auto inline-flex items-center gap-1 text-sm font-semibold text-warning">{{ data.daily.answered ? t('arena.seeAnswers', { n: data.daily.shared }, data.daily.shared) : t('arena.recordAnswer') }}
            <UIcon
              name="i-lucide-arrow-right"
              class="size-4 group-hover:translate-x-0.5 transition-transform"
            />
          </span>
        </NuxtLink>
      </div>

      <div class="grid lg:grid-cols-3 gap-5 items-start">
        <!-- Live rooms -->
        <UCard
          class="lg:col-span-2"
          :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-4' }"
        >
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h2 class="font-semibold text-highlighted flex items-center gap-2">
              <UIcon
                name="i-lucide-radio"
                class="size-4 text-error"
              />
              {{ t('arena.liveNow') }}
              <UBadge
                :label="String(shown.length)"
                color="neutral"
                variant="subtle"
                size="sm"
              />
            </h2>
            <UTabs
              v-model="levelFilter"
              :items="levelItems"
              :content="false"
              size="xs"
            />
          </div>
          <div
            v-if="!shown.length"
            class="rounded-xl border border-dashed border-default py-10 px-4 text-center flex flex-col items-center gap-2"
          >
            <UIcon
              name="i-lucide-mic-off"
              class="size-8 text-dimmed"
            />
            <p class="font-medium text-highlighted">
              {{ t('arena.noRooms') }}
            </p>
            <p class="text-sm text-muted">
              {{ t('arena.noRoomsText') }}
            </p>
            <UButton
              :label="t('arena.createRoom')"
              icon="i-lucide-plus"
              class="mt-2"
              :disabled="!!banned"
              @click="createRoom"
            />
          </div>
          <div
            v-else
            class="grid sm:grid-cols-2 gap-3"
          >
            <div
              v-for="r in shown"
              :key="r.id"
              class="rounded-xl ring ring-default p-4 flex flex-col gap-3 hover:ring-primary/40 transition-colors"
              :data-testid="`arena-room-${r.id}`"
            >
              <div class="flex items-start gap-3">
                <span class="size-10 rounded-lg bg-primary/10 text-primary grid place-items-center shrink-0">
                  <UIcon
                    :name="categoryIcon(r.category)"
                    class="size-5"
                  />
                </span>
                <div class="min-w-0 flex-1">
                  <p class="font-semibold text-highlighted truncate">
                    {{ r.title }}
                  </p>
                  <p class="text-xs text-muted truncate">
                    {{ t(`arena.cat.${r.category}`) }}<template v-if="r.topicTitle && r.topicTitle !== r.title">
                      · {{ r.topicTitle }}
                    </template>
                  </p>
                </div>
                <UBadge
                  :label="r.level"
                  color="neutral"
                  variant="outline"
                  size="sm"
                />
              </div>
              <div class="flex items-center gap-2 text-xs">
                <span class="flex items-center gap-1 font-medium text-default">
                  <UIcon
                    name="i-lucide-users"
                    class="size-3.5"
                  />
                  {{ r.count }}/{{ r.maxMembers }}
                </span>
                <span class="text-dimmed">·</span>
                <span
                  v-if="r.status === 'ACTIVE'"
                  class="text-error font-medium flex items-center gap-1"
                >
                  <span class="size-1.5 rounded-full bg-error" />
                  {{ t('arena.liveLeft', { n: minutesLeft(r) ?? 0 }) }}
                </span>
                <span
                  v-else
                  class="text-success font-medium"
                >{{ t('arena.waitingForPeople') }}</span>
                <span class="text-dimmed">·</span>
                <span class="text-muted">{{ r.format === 'TURNS' ? t('arena.formatTURNS') : t('arena.formatFREE') }}</span>
              </div>
              <UButton
                :label="r.locked ? t('arena.locked') : r.count >= r.maxMembers ? t('arena.full') : t('arena.join')"
                :icon="r.locked ? 'i-lucide-lock' : 'i-lucide-headphones'"
                :disabled="r.locked || r.count >= r.maxMembers || !!banned"
                :variant="r.status === 'OPEN' ? 'solid' : 'soft'"
                block
                @click="join(r)"
              />
            </div>
          </div>
        </UCard>

        <div class="flex flex-col gap-5">
          <!-- Top speakers -->
          <UCard :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-3' }">
            <h2 class="font-semibold text-highlighted flex items-center gap-2">
              <UIcon
                name="i-lucide-trophy"
                class="size-4 text-warning"
              />
              {{ t('arena.topSpeakers') }}
            </h2>
            <p
              v-if="!data.top.length"
              class="text-sm text-muted"
            >
              {{ t('arena.noTop') }}
            </p>
            <div
              v-for="(s, i) in data.top"
              :key="s.id"
              class="flex items-center gap-3"
            >
              <span class="w-6 text-center text-sm">{{ medal(i) }}</span>
              <SpeakingAvatar
                :name="s.name"
                size="sm"
              />
              <span class="flex-1 min-w-0 text-sm font-medium truncate">{{ s.name }}
                <span
                  v-if="s.id === data.me.id"
                  class="text-primary"
                >({{ t('arena.you') }})</span>
              </span>
              <span class="text-xs text-muted">{{ s.level }}</span>
              <span class="text-sm font-bold tabular-nums text-highlighted">{{ s.xp }} XP</span>
            </div>
          </UCard>

          <!-- How it works -->
          <UCard :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-3' }">
            <h2 class="font-semibold text-highlighted flex items-center gap-2">
              <UIcon
                name="i-lucide-shield-check"
                class="size-4 text-success"
              />
              {{ t('arena.safeTitle') }}
            </h2>
            <ul class="text-sm text-muted flex flex-col gap-2">
              <li class="flex gap-2">
                <UIcon
                  name="i-lucide-check"
                  class="size-4 text-success shrink-0 mt-0.5"
                />{{ t('arena.safe1') }}
              </li>
              <li class="flex gap-2">
                <UIcon
                  name="i-lucide-check"
                  class="size-4 text-success shrink-0 mt-0.5"
                />{{ t('arena.safe2') }}
              </li>
              <li class="flex gap-2">
                <UIcon
                  name="i-lucide-check"
                  class="size-4 text-success shrink-0 mt-0.5"
                />{{ t('arena.safe3') }}
              </li>
            </ul>
            <UButton
              :label="t('arena.readGuidelines')"
              color="neutral"
              variant="ghost"
              size="sm"
              icon="i-lucide-book-open"
              class="self-start -ms-2"
              @click="arena.accepted.value = false; arena.ensureGuidelines().then(() => refresh())"
            />
          </UCard>
        </div>
      </div>
    </div>
  </AppPage>
</template>
