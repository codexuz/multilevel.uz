<script setup lang="ts">
import { renderSVG } from 'uqr'
import type { LiveWordStat, VocabLiveConfig } from '#shared/utils/vocab-live'

definePageMeta({ middleware: 'teacher', layout: 'game' })

const { t } = useI18n()
const route = useRoute()
const toast = useToast()
const pin = computed(() => String(route.params.pin ?? '').replace(/\s+/g, ''))

useSeoMeta({
  title: () => `${t('vocabLive.liveGame')} · ${formatLivePin(pin.value)}`,
  robots: 'noindex'
})

interface HostPlayer {
  id: string
  name: string
  avatarUrl: string | null
  teamId: string | null
  team: { id: string, name: string, emoji: string, color: string } | null
  score: number
  streak: number
  bestStreak: number
  correct: number
  wrong: number
  xpAwarded: number
  rank: number
}

interface HostTeam {
  id: string
  name: string
  emoji: string
  color: string
  score: number
  totalScore?: number
  target?: number
  streak?: number
  bestStreak?: number
  mistakes?: number
  memberCount: number
  members: string[]
  lastEvent?: { type: 'correct' | 'wrong', byName: string, answer: string, correctText: string, at: number } | null
  winner?: boolean
}

interface HostState {
  role: 'host'
  gameId: string
  pin: string
  deckId: string
  deckTitle: string
  config: VocabLiveConfig
  phase: 'LOBBY' | 'QUESTION' | 'REVEAL' | 'RELAY_RACING' | 'FINISHED'
  playerCount: number
  players: HostPlayer[]
  teams: HostTeam[]
  questionIndex: number
  totalQuestions: number
  answeredCount: number
  questionStartedAt: number
  questionEndsAt: number
  serverNow: number
  question: {
    index: number
    promptKind: 'EN_TO_LOCAL' | 'LOCAL_TO_EN' | 'DEF_TO_WORD' | 'AUDIO_TO_WORD'
    prompt: string
    subPrompt?: string | null
    audioTerm: string
    options: string[]
    correctIndex: number | null
    correctText: string | null
  } | null
  distribution: number[] | null
  hardestWords: LiveWordStat[]
}

const state = ref<HostState | null>(null)
const loadError = ref<string | null>(null)
const connected = ref(false)
const muted = ref(false)
const isFullscreen = ref(false)
const busyAction = ref<string | null>(null)
const clockOffset = ref(0)
const nowMs = ref(Date.now())

let es: EventSource | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let tickInterval: ReturnType<typeof setInterval> | null = null
let lastSpokenKey = ''
let lastTickSec = -1

const joinUrl = computed(() => {
  if (import.meta.client) return `${window.location.origin}/play/${pin.value}`
  return `/play/${pin.value}`
})

const shortJoinHost = computed(() => {
  if (import.meta.client) return `${window.location.host}/play`
  return '/play'
})

const qrSvg = computed(() => {
  if (!pin.value) return ''
  try {
    return renderSVG(joinUrl.value, { ecc: 'M' })
  } catch {
    return ''
  }
})

const remainingMs = computed(() => {
  if (!state.value || state.value.phase !== 'QUESTION') return 0
  return Math.max(0, state.value.questionEndsAt - (nowMs.value + clockOffset.value))
})

const remainingSec = computed(() => Math.ceil(remainingMs.value / 1000))

const timerPct = computed(() => {
  if (!state.value || state.value.phase !== 'QUESTION') return 0
  const total = Math.max(1000, state.value.config.timePerQuestion * 1000)
  return Math.max(0, Math.min(100, (remainingMs.value / total) * 100))
})

const lobbyTeams = computed(() => {
  if (!state.value || state.value.config.mode === 'CLASSIC') return []
  const map = new Map<string, { id: string, name: string, emoji: string, color: string, players: HostPlayer[] }>()
  for (const p of state.value.players) {
    if (!p.team) continue
    let g = map.get(p.team.id)
    if (!g) {
      g = { ...p.team, players: [] }
      map.set(p.team.id, g)
    }
    g.players.push(p)
  }
  return [...map.values()]
})

const modeLabel = computed(() => {
  const m = state.value?.config.mode
  if (m === 'RELAY') return t('vocabLive.modeRelay')
  if (m === 'TEAM_BATTLE') return t('vocabLive.modeTeamBattle')
  return t('vocabLive.modeClassic')
})

const podiumEntries = computed(() => {
  if (!state.value) return []
  if (state.value.config.mode !== 'CLASSIC' && state.value.teams.length) {
    return state.value.teams.slice(0, 3).map((tm, i) => ({
      rank: i + 1,
      title: `${tm.emoji} ${tm.name}`,
      subtitle: tm.members.join(', '),
      score: state.value!.config.mode === 'RELAY' ? `${tm.score} / ${tm.target ?? state.value!.config.relayTarget}` : `${tm.score} pts`,
      color: tm.color
    }))
  }
  return state.value.players.slice(0, 3).map(p => ({
    rank: p.rank,
    title: p.name,
    subtitle: `${p.correct}/${p.correct + p.wrong}`,
    score: `${p.score} pts`,
    color: p.team?.color ?? '#6366f1'
  }))
})

const podiumOrder = computed(() => {
  const e = podiumEntries.value
  // Classic 2nd - 1st - 3rd visual layout
  return [e[1], e[0], e[2]].filter((x): x is NonNullable<typeof x> => !!x)
})

function handleIncomingState(next: HostState) {
  const prev = state.value
  clockOffset.value = next.serverNow - Date.now()
  state.value = next
  loadError.value = null

  if (!prev) return

  if (next.phase === 'LOBBY' && next.playerCount > prev.playerCount) {
    playLiveSound('join', muted.value)
  }
  if (prev.phase !== 'REVEAL' && next.phase === 'REVEAL') {
    playLiveSound('reveal', muted.value)
  }
  if (prev.phase !== 'FINISHED' && next.phase === 'FINISHED') {
    playLiveSound('podium', muted.value)
  }
  if (next.phase === 'QUESTION' && next.question?.promptKind === 'AUDIO_TO_WORD') {
    const key = `${next.gameId}:${next.question.index}`
    if (key !== lastSpokenKey && !muted.value) {
      lastSpokenKey = key
      void speakWord(next.question.audioTerm)
    }
  }
}

function connectStream() {
  if (!import.meta.client) return
  if (es) {
    es.close()
    es = null
  }
  const url = `/api/vocab/live/${encodeURIComponent(pin.value)}/stream?role=host`
  es = new EventSource(url)
  es.onopen = () => {
    connected.value = true
  }
  es.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data) as { type?: string, state?: HostState }
      if (msg.type === 'state' && msg.state) handleIncomingState(msg.state)
    } catch {
      // Ignore malformed heartbeat
    }
  }
  es.onerror = async () => {
    connected.value = false
    es?.close()
    es = null
    // Check if room still exists before retrying
    try {
      await $fetch(`/api/vocab/live/${encodeURIComponent(pin.value)}`)
      reconnectTimer = setTimeout(connectStream, 2000)
    } catch (e) {
      loadError.value = errorMessage(e) || t('vocabLive.roomNotFound')
    }
  }
}

async function sendAction(action: string, extra?: Record<string, unknown>) {
  busyAction.value = action
  try {
    await $fetch(`/api/vocab/live/${encodeURIComponent(pin.value)}/action`, {
      method: 'POST',
      body: { action, ...extra }
    })
  } catch (e) {
    toast.add({ title: t('vocabLive.error'), description: errorMessage(e), color: 'error' })
  } finally {
    busyAction.value = null
  }
}

async function copyJoinLink() {
  try {
    await navigator.clipboard.writeText(joinUrl.value)
    toast.add({ title: t('vocabLive.linkCopied'), color: 'success', icon: 'i-lucide-check' })
  } catch {
    toast.add({ title: joinUrl.value, color: 'neutral' })
  }
}

async function toggleFullscreen() {
  if (!import.meta.client) return
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen()
    } else {
      await document.exitFullscreen()
    }
  } catch {
    // Fullscreen may be blocked by browser policy
  }
}

function onFullscreenChange() {
  isFullscreen.value = !!document.fullscreenElement
}

function distPct(idx: number): number {
  if (!state.value?.distribution) return 0
  const total = state.value.distribution.reduce((a, b) => a + b, 0)
  if (!total) return 0
  return Math.round(((state.value.distribution[idx] ?? 0) / total) * 100)
}

onMounted(() => {
  connectStream()
  document.addEventListener('fullscreenchange', onFullscreenChange)
  tickInterval = setInterval(() => {
    nowMs.value = Date.now()
    if (state.value?.phase === 'QUESTION') {
      const sec = remainingSec.value
      if (sec > 0 && sec <= 3 && sec !== lastTickSec) {
        lastTickSec = sec
        playLiveSound('tick', muted.value)
      }
    } else {
      lastTickSec = -1
    }
  }, 150)
})

onBeforeUnmount(() => {
  if (reconnectTimer) clearTimeout(reconnectTimer)
  if (tickInterval) clearInterval(tickInterval)
  if (es) es.close()
  if (import.meta.client) document.removeEventListener('fullscreenchange', onFullscreenChange)
})
</script>

<template>
  <div class="min-h-dvh flex flex-col bg-default">
    <!-- Projector top bar -->
    <header class="sticky top-0 z-20 border-b border-default bg-default/90 backdrop-blur px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
      <div class="flex items-center gap-3 min-w-0">
        <UButton
          icon="i-lucide-arrow-left"
          color="neutral"
          variant="ghost"
          size="sm"
          :to="state ? `/teacher/vocabulary/${state.deckId}` : '/teacher/vocabulary'"
        />
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <h1 class="font-extrabold text-highlighted truncate text-base sm:text-lg">
              {{ state?.deckTitle || t('vocabLive.liveGame') }}
            </h1>
            <UBadge
              v-if="state"
              :label="modeLabel"
              color="primary"
              variant="soft"
              size="sm"
              class="shrink-0"
            />
          </div>
          <p class="text-xs text-muted flex items-center gap-2">
            <span>PIN: <strong class="font-mono text-highlighted">{{ formatLivePin(pin) }}</strong></span>
            <span>·</span>
            <span>{{ state?.playerCount ?? 0 }} {{ t('vocabLive.playersShort') }}</span>
            <span
              class="inline-block size-2 rounded-full"
              :class="connected ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'"
            />
          </p>
        </div>
      </div>

      <div class="flex items-center gap-1.5 shrink-0">
        <UButton
          :icon="muted ? 'i-lucide-volume-x' : 'i-lucide-volume-2'"
          color="neutral"
          variant="ghost"
          size="sm"
          :aria-label="muted ? t('vocabLive.unmute') : t('vocabLive.mute')"
          @click="muted = !muted"
        />
        <UButton
          :icon="isFullscreen ? 'i-lucide-minimize-2' : 'i-lucide-maximize-2'"
          color="neutral"
          variant="ghost"
          size="sm"
          :aria-label="t('vocabLive.fullscreen')"
          @click="toggleFullscreen"
        />
        <UButton
          v-if="state && (state.phase === 'QUESTION' || state.phase === 'REVEAL' || state.phase === 'RELAY_RACING')"
          :label="t('vocabLive.endGame')"
          icon="i-lucide-flag"
          color="error"
          variant="soft"
          size="sm"
          :loading="busyAction === 'finish'"
          @click="sendAction('finish')"
        />
      </div>
    </header>

    <!-- Error / Loading -->
    <div
      v-if="loadError"
      class="flex-1 grid place-items-center p-6"
    >
      <UEmpty
        icon="i-lucide-radio-tower"
        :title="t('vocabLive.roomNotFound')"
        :description="loadError"
        :actions="[{ label: t('vocabLive.backToDecks'), to: '/teacher/vocabulary', icon: 'i-lucide-arrow-left' }]"
      />
    </div>

    <div
      v-else-if="!state"
      class="flex-1 grid place-items-center p-6"
    >
      <div class="flex flex-col items-center gap-3 text-muted">
        <UIcon
          name="i-lucide-loader-2"
          class="size-8 animate-spin text-primary"
        />
        <p class="font-semibold">
          {{ t('vocabLive.connecting') }}
        </p>
      </div>
    </div>

    <!-- LOBBY PHASE -->
    <main
      v-else-if="state.phase === 'LOBBY'"
      class="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 flex flex-col gap-6"
    >
      <!-- Big PIN & QR projector banner -->
      <div class="rounded-2xl border border-default bg-elevated/60 p-5 sm:p-8 grid md:grid-cols-[1fr_auto] gap-6 items-center">
        <div class="flex flex-col gap-4">
          <div class="flex flex-wrap items-center gap-2 text-sm text-muted">
            <UIcon
              name="i-lucide-smartphone"
              class="size-4 text-primary"
            />
            <span>{{ t('vocabLive.joinAt') }}</span>
            <code class="px-2 py-0.5 rounded bg-default border border-default font-bold text-highlighted">
              {{ shortJoinHost }}
            </code>
          </div>

          <div class="flex flex-wrap items-baseline gap-4">
            <span class="text-xs font-extrabold uppercase tracking-widest text-muted">
              {{ t('vocabLive.gamePin') }}
            </span>
            <span class="font-mono text-5xl sm:text-7xl font-black tracking-widest text-primary select-all">
              {{ formatLivePin(state.pin) }}
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-2 pt-1">
            <UButton
              :label="t('vocabLive.copyLink')"
              icon="i-lucide-copy"
              color="neutral"
              variant="outline"
              @click="copyJoinLink"
            />
            <UButton
              v-if="state.config.mode !== 'CLASSIC' && state.playerCount >= 2"
              :label="t('vocabLive.shuffleTeams')"
              icon="i-lucide-shuffle"
              color="neutral"
              variant="outline"
              :loading="busyAction === 'shuffle_teams'"
              @click="sendAction('shuffle_teams')"
            />
            <UButton
              :label="t('vocabLive.startGame')"
              icon="i-lucide-play"
              color="primary"
              size="lg"
              :disabled="state.playerCount < 1"
              :loading="busyAction === 'start'"
              data-testid="live-start-game"
              @click="sendAction('start')"
            />
          </div>
        </div>

        <!-- QR code box -->
        <div class="flex flex-col items-center gap-2 justify-self-center md:justify-self-end">
          <div
            class="bg-white p-3 rounded-2xl shadow-sm border border-default size-40 sm:size-44 [&>svg]:w-full [&>svg]:h-full"
            v-html="qrSvg"
          />
          <span class="text-xs font-semibold text-muted">
            {{ t('vocabLive.scanToJoin') }}
          </span>
        </div>
      </div>

      <!-- Waiting roster: Teams or Individual players -->
      <section class="flex flex-col gap-3">
        <div class="flex items-center justify-between">
          <h2 class="text-lg font-extrabold text-highlighted flex items-center gap-2">
            <UIcon
              name="i-lucide-users"
              class="size-5 text-primary"
            />
            {{ t('vocabLive.waitingPlayers', { n: state.playerCount }) }}
          </h2>
          <p
            v-if="state.config.mode === 'RELAY'"
            class="text-xs sm:text-sm text-muted"
          >
            {{ t('vocabLive.relayLobbyHint') }}
          </p>
        </div>

        <div
          v-if="!state.playerCount"
          class="rounded-2xl border border-dashed border-default py-12 text-center text-muted flex flex-col items-center gap-2"
        >
          <UIcon
            name="i-lucide-sparkles"
            class="size-8 text-primary/60 animate-pulse"
          />
          <p class="font-bold text-highlighted">
            {{ t('vocabLive.waitingForStudents') }}
          </p>
          <p class="text-sm max-w-md">
            {{ t('vocabLive.waitingForStudentsSub') }}
          </p>
        </div>

        <!-- Team cards for TEAM_BATTLE / RELAY -->
        <div
          v-else-if="state.config.mode !== 'CLASSIC'"
          class="grid sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          <div
            v-for="tm in lobbyTeams"
            :key="tm.id"
            class="rounded-2xl border-2 p-4 bg-default flex flex-col gap-3"
            :style="{ borderColor: tm.color }"
          >
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="text-2xl">{{ tm.emoji }}</span>
                <span class="font-extrabold text-highlighted text-lg">{{ tm.name }}</span>
              </div>
              <UBadge
                :label="String(tm.players.length)"
                color="neutral"
                variant="subtle"
              />
            </div>
            <div class="flex flex-wrap gap-1.5">
              <div
                v-for="p in tm.players"
                :key="p.id"
                class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-elevated border border-default text-sm font-semibold text-highlighted"
              >
                <span>{{ p.name }}</span>
                <button
                  type="button"
                  class="text-muted hover:text-error cursor-pointer"
                  :title="t('vocabLive.kick')"
                  @click="sendAction('kick', { playerId: p.id })"
                >
                  <UIcon
                    name="i-lucide-x"
                    class="size-3.5"
                  />
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Individual player chips for CLASSIC -->
        <div
          v-else
          class="flex flex-wrap gap-2.5"
        >
          <div
            v-for="p in state.players"
            :key="p.id"
            class="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-elevated border border-default text-base font-bold text-highlighted shadow-xs"
          >
            <UAvatar
              :src="p.avatarUrl || undefined"
              :alt="p.name"
              size="2xs"
            />
            <span>{{ p.name }}</span>
            <button
              type="button"
              class="text-muted hover:text-error cursor-pointer"
              :title="t('vocabLive.kick')"
              @click="sendAction('kick', { playerId: p.id })"
            >
              <UIcon
                name="i-lucide-x"
                class="size-4"
              />
            </button>
          </div>
        </div>
      </section>
    </main>

    <!-- QUESTION & REVEAL PHASE (CLASSIC / TEAM_BATTLE) -->
    <main
      v-else-if="(state.phase === 'QUESTION' || state.phase === 'REVEAL') && state.question"
      class="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 flex flex-col gap-5"
    >
      <!-- Round status bar -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-3">
          <UBadge
            :label="`${state.questionIndex + 1} / ${state.totalQuestions}`"
            color="primary"
            variant="solid"
            size="lg"
          />
          <span class="text-sm font-bold text-muted">
            {{ t('vocabLive.answeredCount', { answered: state.answeredCount, total: state.playerCount }) }}
          </span>
        </div>

        <div class="flex items-center gap-3">
          <div
            v-if="state.phase === 'QUESTION'"
            class="flex items-center gap-2 px-3.5 py-1.5 rounded-full font-mono text-xl font-black"
            :class="remainingSec <= 4 ? 'bg-rose-500/15 text-rose-500 animate-pulse' : 'bg-primary/10 text-primary'"
          >
            <UIcon
              name="i-lucide-timer"
              class="size-5"
            />
            <span>{{ remainingSec }}s</span>
          </div>

          <UButton
            v-if="state.phase === 'QUESTION'"
            :label="t('vocabLive.revealNow')"
            icon="i-lucide-eye"
            color="neutral"
            variant="outline"
            :loading="busyAction === 'reveal'"
            @click="sendAction('reveal')"
          />
          <UButton
            v-else
            :label="state.questionIndex + 1 < state.totalQuestions ? t('vocabLive.nextQuestion') : t('vocabLive.showPodium')"
            icon="i-lucide-arrow-right"
            trailing
            color="primary"
            size="lg"
            :loading="busyAction === 'next'"
            data-testid="live-next-question"
            @click="sendAction('next')"
          />
        </div>
      </div>

      <!-- Countdown progress bar -->
      <div
        v-if="state.phase === 'QUESTION'"
        class="h-2.5 w-full rounded-full bg-elevated overflow-hidden"
      >
        <div
          class="h-full rounded-full transition-all duration-150"
          :class="remainingSec <= 4 ? 'bg-rose-500' : 'bg-primary'"
          :style="{ width: `${timerPct}%` }"
        />
      </div>

      <!-- Big Prompt Card -->
      <div class="rounded-3xl border border-default bg-elevated/60 px-6 py-8 sm:py-10 text-center flex flex-col items-center justify-center gap-3 min-h-40">
        <template v-if="state.question.promptKind === 'AUDIO_TO_WORD'">
          <UButton
            icon="i-lucide-volume-2"
            :label="t('vocabLive.listenAndChoose')"
            size="xl"
            color="primary"
            class="rounded-full px-8 py-4 text-lg font-extrabold"
            @click="speakWord(state.question.audioTerm)"
          />
          <p
            v-if="state.phase === 'REVEAL'"
            class="text-2xl font-black text-highlighted mt-2"
          >
            {{ state.question.correctText }}
          </p>
        </template>
        <template v-else>
          <p class="text-3xl sm:text-5xl font-black text-highlighted leading-tight max-w-4xl">
            {{ state.question.prompt }}
          </p>
          <p
            v-if="state.question.subPrompt"
            class="text-base sm:text-lg text-muted font-medium"
          >
            {{ state.question.subPrompt }}
          </p>
          <UButton
            v-if="state.question.audioTerm && (state.question.promptKind === 'EN_TO_LOCAL' || state.phase === 'REVEAL')"
            icon="i-lucide-volume-2"
            color="neutral"
            variant="ghost"
            size="sm"
            :label="t('vocabLive.pronounce')"
            @click="speakWord(state.question.audioTerm)"
          />
        </template>
      </div>

      <!-- 4 Kahoot Answer Tiles -->
      <div class="grid sm:grid-cols-2 gap-3 sm:gap-4">
        <div
          v-for="(opt, idx) in state.question.options"
          :key="idx"
          class="rounded-2xl p-4 sm:p-5 transition-all flex flex-col gap-3 shadow-sm"
          :class="[
            KAHOOT_TILES[idx % 4]!.bg,
            state.phase === 'REVEAL' && state.question.correctIndex !== idx ? 'opacity-40 scale-[0.98]' : '',
            state.phase === 'REVEAL' && state.question.correctIndex === idx ? 'ring-4 ring-white shadow-lg scale-[1.01]' : ''
          ]"
        >
          <div class="flex items-center gap-3">
            <span class="grid place-items-center size-10 rounded-xl bg-black/20 text-xl font-black shrink-0">
              {{ KAHOOT_TILES[idx % 4]!.shape }}
            </span>
            <span class="text-xl sm:text-2xl font-extrabold leading-snug flex-1">
              {{ opt }}
            </span>
            <UIcon
              v-if="state.phase === 'REVEAL' && state.question.correctIndex === idx"
              name="i-lucide-check-circle-2"
              class="size-8 shrink-0"
            />
          </div>

          <!-- Distribution histogram bar on REVEAL -->
          <div
            v-if="state.phase === 'REVEAL' && state.distribution"
            class="flex items-center gap-2 text-sm font-bold"
          >
            <div class="flex-1 h-2.5 rounded-full bg-black/25 overflow-hidden">
              <div
                class="h-full bg-white/90 rounded-full transition-all duration-500"
                :style="{ width: `${distPct(idx)}%` }"
              />
            </div>
            <span class="font-mono shrink-0">
              {{ state.distribution[idx] ?? 0 }} ({{ distPct(idx) }}%)
            </span>
          </div>
        </div>
      </div>

      <!-- Mini Standings on REVEAL -->
      <div
        v-if="state.phase === 'REVEAL'"
        class="rounded-2xl border border-default bg-elevated/40 p-4 flex flex-col gap-3"
      >
        <p class="text-xs font-extrabold uppercase tracking-wider text-muted">
          {{ state.config.mode === 'TEAM_BATTLE' ? t('vocabLive.teamStandings') : t('vocabLive.topPlayers') }}
        </p>

        <div
          v-if="state.config.mode === 'TEAM_BATTLE'"
          class="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5"
        >
          <div
            v-for="(tm, idx) in state.teams"
            :key="tm.id"
            class="rounded-xl border border-default bg-default px-3.5 py-2.5 flex items-center justify-between gap-2"
          >
            <div class="flex items-center gap-2 min-w-0">
              <span class="font-mono font-black text-muted w-5">#{{ idx + 1 }}</span>
              <span class="text-xl">{{ tm.emoji }}</span>
              <span class="font-bold text-highlighted truncate">{{ tm.name }}</span>
            </div>
            <span class="font-mono font-black text-primary shrink-0">{{ tm.score }}</span>
          </div>
        </div>

        <div
          v-else
          class="grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5"
        >
          <div
            v-for="p in state.players.slice(0, 5)"
            :key="p.id"
            class="rounded-xl border border-default bg-default px-3.5 py-2.5 flex items-center justify-between gap-2"
          >
            <div class="flex items-center gap-2 min-w-0">
              <span class="font-mono font-black text-muted">#{{ p.rank }}</span>
              <span class="font-bold text-highlighted truncate">{{ p.name }}</span>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span
                v-if="p.streak >= 2"
                class="text-xs font-bold text-amber-500"
              >🔥{{ p.streak }}</span>
              <span class="font-mono font-black text-primary">{{ p.score }}</span>
            </div>
          </div>
        </div>
      </div>
    </main>

    <!-- RELAY RACING PHASE (Quizlet Live Team Race Track) -->
    <main
      v-else-if="state.phase === 'RELAY_RACING'"
      class="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 flex flex-col gap-5"
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-2xl sm:text-3xl font-black text-highlighted">
            🏁 {{ t('vocabLive.relayRaceTitle', { target: state.config.relayTarget }) }}
          </h2>
          <p class="text-sm text-muted">
            {{ t('vocabLive.relayRaceSubtitle') }}
          </p>
        </div>
        <UBadge
          :label="`${t('vocabLive.goal')}: ${state.config.relayTarget}`"
          color="primary"
          size="lg"
        />
      </div>

      <div class="flex flex-col gap-4">
        <div
          v-for="(tm, idx) in state.teams"
          :key="tm.id"
          class="rounded-2xl border-2 bg-default p-4 sm:p-5 flex flex-col gap-3 transition-all"
          :style="{ borderColor: tm.color }"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-3 min-w-0">
              <span class="font-mono font-black text-lg text-muted w-7">#{{ idx + 1 }}</span>
              <span class="text-3xl">{{ tm.emoji }}</span>
              <div class="min-w-0">
                <p class="font-black text-xl text-highlighted truncate">
                  {{ tm.name }}
                </p>
                <p class="text-xs text-muted truncate">
                  {{ tm.members.join(' · ') }}
                </p>
              </div>
            </div>

            <div class="flex items-center gap-3 shrink-0">
              <span
                v-if="tm.lastEvent"
                class="text-xs font-bold px-2.5 py-1 rounded-full"
                :class="tm.lastEvent.type === 'correct'
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'"
              >
                <template v-if="tm.lastEvent.type === 'correct'">
                  ✓ {{ tm.lastEvent.byName }}
                </template>
                <template v-else>
                  ✗ {{ tm.lastEvent.byName }} → {{ tm.lastEvent.correctText }}
                </template>
              </span>
              <span
                v-if="(tm.streak ?? 0) >= 2"
                class="text-sm font-black text-amber-500"
              >
                🔥 {{ tm.streak }}
              </span>
              <span class="font-mono text-2xl font-black text-highlighted">
                {{ tm.score }} <span class="text-sm text-muted">/ {{ tm.target ?? state.config.relayTarget }}</span>
              </span>
            </div>
          </div>

          <!-- Horizontal race track bar -->
          <div class="relative h-5 rounded-full bg-elevated overflow-hidden">
            <div
              class="h-full rounded-full transition-all duration-500 ease-out flex items-center justify-end pr-2"
              :style="{
                width: `${Math.max(4, Math.min(100, (tm.score / Math.max(1, tm.target ?? state.config.relayTarget)) * 100))}%`,
                backgroundColor: tm.color
              }"
            >
              <span class="text-xs leading-none">{{ tm.emoji }}</span>
            </div>
          </div>
        </div>
      </div>
    </main>

    <!-- FINISHED / PODIUM & HARDEST WORDS PHASE -->
    <main
      v-else-if="state.phase === 'FINISHED'"
      class="flex-1 max-w-5xl w-full mx-auto p-4 sm:p-6 flex flex-col gap-8"
    >
      <div class="text-center flex flex-col items-center gap-2">
        <span class="text-5xl">🏆</span>
        <h2 class="text-3xl sm:text-4xl font-black text-highlighted">
          {{ t('vocabLive.podiumTitle') }}
        </h2>
        <div class="flex flex-wrap items-center justify-center gap-2 mt-2">
          <UButton
            :label="t('vocabLive.playAgain')"
            icon="i-lucide-rotate-ccw"
            color="primary"
            size="lg"
            :loading="busyAction === 'play_again'"
            data-testid="live-play-again"
            @click="sendAction('play_again')"
          />
          <UButton
            :label="t('vocabLive.backToDeck')"
            icon="i-lucide-arrow-left"
            color="neutral"
            variant="outline"
            size="lg"
            :to="`/teacher/vocabulary/${state.deckId}`"
          />
        </div>
      </div>

      <!-- Visual Podium (2nd - 1st - 3rd) -->
      <div
        v-if="podiumOrder.length"
        class="grid grid-cols-3 gap-3 sm:gap-5 items-end max-w-3xl w-full mx-auto pt-4"
      >
        <div
          v-for="entry in podiumOrder"
          :key="entry.rank"
          class="flex flex-col items-center text-center gap-2"
        >
          <p class="font-black text-base sm:text-xl text-highlighted truncate max-w-full">
            {{ entry.title }}
          </p>
          <p class="text-xs text-muted truncate max-w-full">
            {{ entry.subtitle }}
          </p>
          <div
            class="w-full rounded-t-2xl flex flex-col items-center justify-center text-white font-black shadow-md px-2"
            :class="entry.rank === 1 ? 'h-40 sm:h-48 bg-amber-500' : entry.rank === 2 ? 'h-30 sm:h-36 bg-slate-400' : 'h-24 sm:h-28 bg-amber-700'"
          >
            <span class="text-3xl sm:text-4xl">
              {{ entry.rank === 1 ? '🥇' : entry.rank === 2 ? '🥈' : '🥉' }}
            </span>
            <span class="font-mono text-sm sm:text-lg mt-1">{{ entry.score }}</span>
          </div>
        </div>
      </div>

      <!-- Hardest Words Review -->
      <section
        v-if="state.hardestWords.length"
        class="flex flex-col gap-3"
      >
        <h3 class="text-lg font-extrabold text-highlighted flex items-center gap-2">
          <UIcon
            name="i-lucide-flame"
            class="size-5 text-rose-500"
          />
          {{ t('vocabLive.hardestWords') }}
        </h3>
        <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div
            v-for="w in state.hardestWords"
            :key="w.cardId"
            class="rounded-xl border border-default bg-elevated/40 p-3.5 flex flex-col gap-2"
          >
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="font-extrabold text-highlighted truncate">
                  {{ w.term }}
                </p>
                <p class="text-sm text-muted truncate">
                  {{ w.translation }}
                </p>
              </div>
              <UButton
                icon="i-lucide-volume-2"
                color="neutral"
                variant="ghost"
                size="xs"
                @click="speakWord(w.term)"
              />
            </div>
            <div class="flex items-center justify-between text-xs">
              <UBadge
                :label="`${w.accuracy}%`"
                :color="w.accuracy < 50 ? 'error' : w.accuracy < 80 ? 'warning' : 'success'"
                variant="soft"
                size="xs"
              />
              <span class="text-muted">✓ {{ w.correct }} · ✗ {{ w.wrong }}</span>
            </div>
          </div>
        </div>
      </section>

      <!-- Full Standings Table -->
      <section class="flex flex-col gap-3">
        <h3 class="text-lg font-extrabold text-highlighted">
          {{ t('vocabLive.fullStandings') }}
        </h3>
        <div class="divide-y divide-default rounded-2xl border border-default overflow-hidden bg-default">
          <div
            v-for="p in state.players"
            :key="p.id"
            class="px-4 py-3 flex items-center justify-between gap-3"
          >
            <div class="flex items-center gap-3 min-w-0">
              <span class="font-mono font-black text-muted w-7">#{{ p.rank }}</span>
              <span
                v-if="p.team"
                class="text-lg"
                :title="p.team.name"
              >{{ p.team.emoji }}</span>
              <span class="font-bold text-highlighted truncate">{{ p.name }}</span>
            </div>
            <div class="flex items-center gap-4 text-sm shrink-0">
              <span class="text-muted hidden sm:inline">✓ {{ p.correct }} / ✗ {{ p.wrong }}</span>
              <UBadge
                v-if="p.xpAwarded > 0"
                :label="`+${p.xpAwarded} XP`"
                color="success"
                variant="soft"
                size="xs"
              />
              <span class="font-mono font-black text-primary w-16 text-end">{{ p.score }}</span>
            </div>
          </div>
        </div>
      </section>
    </main>
  </div>
</template>
