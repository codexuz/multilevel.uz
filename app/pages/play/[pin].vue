<script setup lang="ts">
import type { VocabLiveConfig } from '#shared/utils/vocab-live'

definePageMeta({ layout: 'game' })

const { t } = useI18n()
const route = useRoute()
const toast = useToast()
const { me } = useMe()

const pin = computed(() => String(route.params.pin ?? '').replace(/\D/g, ''))
const storageKey = computed(() => `vocab-live-session:${pin.value}`)

useSeoMeta({
  title: () => `${t('vocabLive.liveGame')} · ${formatLivePin(pin.value)}`,
  robots: 'noindex'
})

interface RoomPreview {
  pin: string
  deckTitle: string
  mode: VocabLiveConfig['mode']
  phase: string
  playerCount: number
}

interface PlayerState {
  role?: 'player'
  kicked?: boolean
  pin?: string
  deckTitle?: string
  config?: VocabLiveConfig
  phase: 'LOBBY' | 'QUESTION' | 'REVEAL' | 'RELAY_RACING' | 'FINISHED'
  playerCount?: number
  serverNow?: number
  me?: {
    id: string
    name: string
    score: number
    streak: number
    bestStreak: number
    correct: number
    wrong: number
    xpAwarded: number
    rank: number
  }
  team?: { id: string, name: string, emoji: string, color: string } | null
  teammates?: Array<{ id: string, name: string }>
  teams?: Array<{ id: string, name: string, emoji: string, color: string, score: number, target?: number, winner?: boolean }>
  podium?: Array<{ id: string, name: string, score: number, rank: number }>
  questionIndex?: number
  totalQuestions?: number
  questionEndsAt?: number
  question?: {
    index: number
    promptKind: 'EN_TO_LOCAL' | 'LOCAL_TO_EN' | 'DEF_TO_WORD' | 'AUDIO_TO_WORD'
    prompt: string
    subPrompt?: string | null
    audioTerm: string
    options: string[]
    correctIndex: number | null
    correctText: string | null
  } | null
  myAnswer?: {
    optionIndex: number
    correct: boolean | null
    points: number | null
  } | null
  relay?: {
    score: number
    target: number
    streak: number
    mistakes: number
    roundId: number
    waitingNext: boolean
    lastEvent: { type: 'correct' | 'wrong', byName: string, answer: string, correctText: string, at: number } | null
    promptKind: 'EN_TO_LOCAL' | 'LOCAL_TO_EN' | 'DEF_TO_WORD' | 'AUDIO_TO_WORD' | null
    prompt: string
    subPrompt?: string | null
    audioTerm: string
    options: string[]
  } | null
}

const preview = ref<RoomPreview | null>(null)
const roomError = ref<string | null>(null)
const loadingPreview = ref(true)

const nickname = ref('')
const joining = ref(false)
const session = ref<{ playerId: string, token: string, name: string } | null>(null)
const state = ref<PlayerState | null>(null)
const connected = ref(false)
const muted = ref(false)
const submitting = ref(false)
const clockOffset = ref(0)
const nowMs = ref(Date.now())

let es: EventSource | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let tickInterval: ReturnType<typeof setInterval> | null = null
let lastRelayEventAt = 0

watch(me, (u) => {
  if (u?.name && !nickname.value) nickname.value = u.name
}, { immediate: true })

const remainingMs = computed(() => {
  if (!state.value || state.value.phase !== 'QUESTION' || !state.value.questionEndsAt) return 0
  return Math.max(0, state.value.questionEndsAt - (nowMs.value + clockOffset.value))
})

const remainingSec = computed(() => Math.ceil(remainingMs.value / 1000))

const timerPct = computed(() => {
  if (!state.value || state.value.phase !== 'QUESTION' || !state.value.config) return 0
  const total = Math.max(1000, state.value.config.timePerQuestion * 1000)
  return Math.max(0, Math.min(100, (remainingMs.value / total) * 100))
})

const myTeamRank = computed(() => {
  if (!state.value?.team || !state.value.teams?.length) return null
  const idx = state.value.teams.findIndex(tm => tm.id === state.value!.team!.id)
  return idx >= 0 ? idx + 1 : null
})

const myAccuracy = computed(() => {
  const m = state.value?.me
  if (!m) return 0
  const total = m.correct + m.wrong
  return total ? Math.round((m.correct / total) * 100) : 0
})

function modeLabel(mode?: VocabLiveConfig['mode']) {
  if (mode === 'RELAY') return t('vocabLive.modeRelay')
  if (mode === 'TEAM_BATTLE') return t('vocabLive.modeTeamBattle')
  return t('vocabLive.modeClassic')
}

function handleIncomingState(next: PlayerState) {
  const prev = state.value
  if (next.serverNow) clockOffset.value = next.serverNow - Date.now()
  state.value = next

  if (next.kicked) {
    if (import.meta.client) sessionStorage.removeItem(storageKey.value)
    es?.close()
    es = null
    return
  }

  // Feedback sounds on reveal / relay events / finish
  if (prev && prev.phase !== 'REVEAL' && next.phase === 'REVEAL') {
    if (next.myAnswer?.correct === true) playLiveSound('correct', muted.value)
    else if (next.myAnswer?.correct === false) playLiveSound('wrong', muted.value)
  }
  if (next.phase === 'RELAY_RACING' && next.relay?.lastEvent && next.relay.lastEvent.at > lastRelayEventAt) {
    lastRelayEventAt = next.relay.lastEvent.at
    playLiveSound(next.relay.lastEvent.type === 'correct' ? 'correct' : 'wrong', muted.value)
  }
  if (prev && prev.phase !== 'FINISHED' && next.phase === 'FINISHED') {
    playLiveSound('podium', muted.value)
  }
}

function connectStream(sess: { playerId: string, token: string, name: string }) {
  if (!import.meta.client) return
  if (es) {
    es.close()
    es = null
  }
  let openedOnce = false
  const params = new URLSearchParams({ playerId: sess.playerId, token: sess.token })
  es = new EventSource(`/api/vocab/live/${encodeURIComponent(pin.value)}/stream?${params.toString()}`)
  es.onopen = () => {
    openedOnce = true
    connected.value = true
  }
  es.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data) as { type?: string, state?: PlayerState }
      if (msg.type === 'state' && msg.state) handleIncomingState(msg.state)
    } catch {
      // Ignore ping
    }
  }
  es.onerror = async () => {
    connected.value = false
    es?.close()
    es = null
    try {
      await $fetch(`/api/vocab/live/${encodeURIComponent(pin.value)}`)
      if (!openedOnce) {
        // Stale or revoked player token for an active room — return to the Join form.
        if (import.meta.client) sessionStorage.removeItem(storageKey.value)
        session.value = null
        state.value = null
        return
      }
      reconnectTimer = setTimeout(() => {
        if (session.value) connectStream(session.value)
      }, 2000)
    } catch {
      // Room ended or session invalidated — clear saved session so user sees clean error
      if (import.meta.client) sessionStorage.removeItem(storageKey.value)
      session.value = null
      roomError.value = t('vocabLive.roomNotFound')
    }
  }
}

async function joinRoom() {
  const cleanName = nickname.value.trim()
  if (!cleanName) return
  joining.value = true
  try {
    const res = await $fetch<{ pin: string, playerId: string, token: string, name: string }>(`/api/vocab/live/${encodeURIComponent(pin.value)}/join`, {
      method: 'POST',
      body: { name: cleanName }
    })
    session.value = { playerId: res.playerId, token: res.token, name: res.name }
    if (import.meta.client) sessionStorage.setItem(storageKey.value, JSON.stringify(session.value))
    connectStream(session.value)
  } catch (e) {
    toast.add({ title: t('vocabLive.error'), description: errorMessage(e), color: 'error' })
  } finally {
    joining.value = false
  }
}

async function submitKahoot(optionIndex: number) {
  if (!session.value || !state.value || state.value.phase !== 'QUESTION' || state.value.myAnswer || submitting.value) return
  submitting.value = true
  try {
    await $fetch(`/api/vocab/live/${encodeURIComponent(pin.value)}/answer`, {
      method: 'POST',
      body: {
        playerId: session.value.playerId,
        token: session.value.token,
        optionIndex
      }
    })
  } catch (e) {
    toast.add({ title: t('vocabLive.error'), description: errorMessage(e), color: 'error' })
  } finally {
    submitting.value = false
  }
}

async function submitRelay(optionText: string) {
  if (!session.value || !state.value?.relay || state.value.relay.waitingNext || submitting.value) return
  submitting.value = true
  try {
    await $fetch(`/api/vocab/live/${encodeURIComponent(pin.value)}/answer`, {
      method: 'POST',
      body: {
        playerId: session.value.playerId,
        token: session.value.token,
        optionText,
        roundId: state.value.relay.roundId
      }
    })
  } catch (e) {
    toast.add({ title: t('vocabLive.error'), description: errorMessage(e), color: 'error' })
  } finally {
    submitting.value = false
  }
}

onMounted(async () => {
  tickInterval = setInterval(() => {
    nowMs.value = Date.now()
  }, 150)

  try {
    preview.value = await $fetch<RoomPreview>(`/api/vocab/live/${encodeURIComponent(pin.value)}`)
  } catch (e) {
    roomError.value = errorMessage(e) || t('vocabLive.roomNotFound')
    loadingPreview.value = false
    return
  } finally {
    loadingPreview.value = false
  }

  // Restore saved player session on refresh
  try {
    const raw = sessionStorage.getItem(storageKey.value)
    if (raw) {
      const saved = JSON.parse(raw) as { playerId?: string, token?: string, name?: string }
      if (saved.playerId && saved.token && saved.name) {
        session.value = { playerId: saved.playerId, token: saved.token, name: saved.name }
        connectStream(session.value)
      }
    }
  } catch {
    // Ignore storage errors
  }
})

onBeforeUnmount(() => {
  if (reconnectTimer) clearTimeout(reconnectTimer)
  if (tickInterval) clearInterval(tickInterval)
  if (es) es.close()
})
</script>

<template>
  <div class="min-h-dvh flex flex-col bg-default">
    <!-- Room not found -->
    <div
      v-if="roomError"
      class="flex-1 grid place-items-center p-6"
    >
      <UEmpty
        icon="i-lucide-radio-tower"
        :title="t('vocabLive.roomNotFound')"
        :description="roomError"
        :actions="[{ label: t('vocabLive.tryAnotherPin'), to: '/play', icon: 'i-lucide-arrow-left' }]"
      />
    </div>

    <!-- Loading preview -->
    <div
      v-else-if="loadingPreview"
      class="flex-1 grid place-items-center p-6"
    >
      <UIcon
        name="i-lucide-loader-2"
        class="size-8 animate-spin text-primary"
      />
    </div>

    <!-- Kicked state -->
    <div
      v-else-if="state?.kicked"
      class="flex-1 grid place-items-center p-6"
    >
      <UEmpty
        icon="i-lucide-user-x"
        :title="t('vocabLive.removedFromGame')"
        :actions="[{ label: t('vocabLive.tryAnotherPin'), to: '/play' }]"
      />
    </div>

    <!-- JOIN FORM (before player joins) -->
    <div
      v-else-if="!session"
      class="flex-1 flex flex-col items-center justify-center p-4"
    >
      <div class="w-full max-w-md flex flex-col gap-5">
        <div class="text-center flex flex-col items-center gap-2">
          <UBadge
            :label="modeLabel(preview?.mode)"
            color="primary"
            variant="soft"
            size="lg"
          />
          <h1 class="text-2xl sm:text-3xl font-black text-highlighted">
            {{ preview?.deckTitle }}
          </h1>
          <p class="font-mono text-sm text-muted">
            PIN: <strong class="text-highlighted">{{ formatLivePin(pin) }}</strong>
          </p>
        </div>

        <UCard class="shadow-sm">
          <form
            class="flex flex-col gap-4"
            @submit.prevent="joinRoom"
          >
            <UFormField
              :label="t('vocabLive.yourName')"
              required
            >
              <UInput
                v-model="nickname"
                size="xl"
                maxlength="30"
                :placeholder="t('vocabLive.yourNamePlaceholder')"
                autofocus
                class="w-full"
                data-testid="live-nickname-input"
              />
            </UFormField>

            <UButton
              type="submit"
              :label="t('vocabLive.joinGame')"
              icon="i-lucide-play"
              size="xl"
              block
              :loading="joining"
              :disabled="!nickname.trim()"
              data-testid="live-join-submit"
            />
          </form>
        </UCard>

        <div class="text-center">
          <UButton
            :label="t('vocabLive.changePin')"
            to="/play"
            color="neutral"
            variant="ghost"
            size="sm"
          />
        </div>
      </div>
    </div>

    <!-- Connecting to SSE -->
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

    <!-- ACTIVE PLAYER ARENA -->
    <template v-else>
      <!-- Compact mobile top bar -->
      <header class="sticky top-0 z-20 border-b border-default bg-default/90 backdrop-blur px-4 py-2.5 flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <span
            v-if="state.team"
            class="text-xl shrink-0"
          >{{ state.team.emoji }}</span>
          <div class="min-w-0">
            <p class="font-extrabold text-sm text-highlighted truncate">
              {{ state.me?.name || session.name }}
            </p>
            <p class="text-xs text-muted truncate">
              {{ state.team ? state.team.name : state.deckTitle }}
            </p>
          </div>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <span
            v-if="(state.me?.streak ?? 0) >= 2 && state.config?.mode !== 'RELAY'"
            class="text-xs font-black text-amber-500"
          >🔥{{ state.me?.streak }}</span>
          <UBadge
            v-if="state.config?.mode !== 'RELAY'"
            :label="`${state.me?.score ?? 0}`"
            color="primary"
            variant="soft"
            class="font-mono font-black"
          />
          <UButton
            :icon="muted ? 'i-lucide-volume-x' : 'i-lucide-volume-2'"
            color="neutral"
            variant="ghost"
            size="xs"
            @click="muted = !muted"
          />
          <span
            class="size-2 rounded-full"
            :class="connected ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'"
          />
        </div>
      </header>

      <!-- PLAYER LOBBY -->
      <main
        v-if="state.phase === 'LOBBY'"
        class="flex-1 flex flex-col items-center justify-center p-5 text-center gap-5 max-w-md w-full mx-auto"
      >
        <div class="grid place-items-center size-20 rounded-full bg-emerald-500/15 text-emerald-500">
          <UIcon
            name="i-lucide-check"
            class="size-10"
          />
        </div>

        <div class="flex flex-col gap-1">
          <h2 class="text-2xl font-black text-highlighted">
            {{ t('vocabLive.youAreIn') }}
          </h2>
          <p class="text-sm text-muted">
            {{ t('vocabLive.watchScreen') }}
          </p>
        </div>

        <!-- Team assignment card in TEAM_BATTLE / RELAY -->
        <div
          v-if="state.team"
          class="w-full rounded-2xl border-2 p-4 bg-elevated/40 flex flex-col gap-3"
          :style="{ borderColor: state.team.color }"
        >
          <div class="flex items-center justify-center gap-2">
            <span class="text-3xl">{{ state.team.emoji }}</span>
            <span class="text-xl font-black text-highlighted">{{ state.team.name }}</span>
          </div>
          <p class="text-xs font-semibold text-muted">
            {{ t('vocabLive.sitWithTeam') }}
          </p>
          <div
            v-if="state.teammates?.length"
            class="flex flex-wrap justify-center gap-1.5"
          >
            <UBadge
              v-for="m in state.teammates"
              :key="m.id"
              :label="m.name"
              :color="m.id === state.me?.id ? 'primary' : 'neutral'"
              variant="soft"
            />
          </div>
        </div>
      </main>

      <!-- PLAYER QUESTION / REVEAL (CLASSIC & TEAM_BATTLE) -->
      <main
        v-else-if="(state.phase === 'QUESTION' || state.phase === 'REVEAL') && state.question"
        class="flex-1 max-w-2xl w-full mx-auto p-4 flex flex-col gap-4"
      >
        <!-- Progress & timer -->
        <div class="flex items-center justify-between text-xs font-bold text-muted">
          <span>{{ (state.questionIndex ?? 0) + 1 }} / {{ state.totalQuestions }}</span>
          <span
            v-if="state.phase === 'QUESTION'"
            class="font-mono text-base font-black"
            :class="remainingSec <= 4 ? 'text-rose-500' : 'text-primary'"
          >
            {{ remainingSec }}s
          </span>
        </div>

        <div
          v-if="state.phase === 'QUESTION'"
          class="h-2 rounded-full bg-elevated overflow-hidden"
        >
          <div
            class="h-full rounded-full transition-all duration-150"
            :class="remainingSec <= 4 ? 'bg-rose-500' : 'bg-primary'"
            :style="{ width: `${timerPct}%` }"
          />
        </div>

        <!-- REVEAL Result Banner -->
        <div
          v-if="state.phase === 'REVEAL'"
          class="rounded-2xl p-5 text-center text-white flex flex-col items-center gap-2 shadow-md"
          :class="state.myAnswer?.correct ? 'bg-emerald-600' : 'bg-rose-600'"
        >
          <UIcon
            :name="state.myAnswer?.correct ? 'i-lucide-check-circle-2' : 'i-lucide-x-circle'"
            class="size-12"
          />
          <p class="text-2xl font-black">
            {{ state.myAnswer?.correct ? t('vocabLive.correct') : state.myAnswer ? t('vocabLive.incorrect') : t('vocabLive.timeUp') }}
          </p>
          <p
            v-if="state.myAnswer?.correct"
            class="text-lg font-mono font-extrabold"
          >
            +{{ state.myAnswer.points }} pts
          </p>
          <p
            v-else-if="state.question.correctText"
            class="text-sm font-semibold opacity-95"
          >
            {{ t('vocabLive.correctAnswerWas') }}: <strong>{{ state.question.correctText }}</strong>
          </p>
          <UBadge
            v-if="state.me"
            :label="t('vocabLive.currentRank', { rank: state.me.rank, total: state.playerCount ?? 0 })"
            color="neutral"
            variant="solid"
            class="mt-1"
          />
        </div>

        <!-- Prompt Card -->
        <div class="rounded-2xl border border-default bg-elevated/50 p-5 text-center flex flex-col items-center gap-2">
          <template v-if="state.question.promptKind === 'AUDIO_TO_WORD'">
            <UButton
              icon="i-lucide-volume-2"
              :label="t('vocabLive.playAudio')"
              size="lg"
              color="primary"
              class="rounded-full"
              @click="speakWord(state.question.audioTerm)"
            />
          </template>
          <template v-else>
            <p class="text-2xl sm:text-3xl font-black text-highlighted leading-snug">
              {{ state.question.prompt }}
            </p>
            <p
              v-if="state.question.subPrompt"
              class="text-xs text-muted"
            >
              {{ state.question.subPrompt }}
            </p>
          </template>
        </div>

        <!-- Locked-in waiting state -->
        <div
          v-if="state.phase === 'QUESTION' && state.myAnswer"
          class="flex-1 flex flex-col items-center justify-center gap-3 py-6 text-center"
        >
          <div
            class="size-16 rounded-2xl grid place-items-center text-3xl font-black shadow-md animate-pulse"
            :class="KAHOOT_TILES[state.myAnswer.optionIndex % 4]!.bg"
          >
            {{ KAHOOT_TILES[state.myAnswer.optionIndex % 4]!.shape }}
          </div>
          <p class="font-extrabold text-highlighted text-lg">
            {{ t('vocabLive.answerLocked') }}
          </p>
          <p class="text-sm text-muted">
            {{ t('vocabLive.waitingOthers') }}
          </p>
        </div>

        <!-- 4 Tactile Answer Buttons -->
        <div
          v-else-if="state.phase === 'QUESTION'"
          class="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1"
        >
          <button
            v-for="(opt, idx) in state.question.options"
            :key="idx"
            type="button"
            :disabled="submitting"
            class="rounded-2xl p-5 text-start flex items-center gap-3.5 shadow-sm transition cursor-pointer min-h-20"
            :class="[KAHOOT_TILES[idx % 4]!.bg, KAHOOT_TILES[idx % 4]!.hover]"
            data-testid="live-answer-tile"
            @click="submitKahoot(idx)"
          >
            <span class="grid place-items-center size-10 rounded-xl bg-black/20 text-xl font-black shrink-0">
              {{ KAHOOT_TILES[idx % 4]!.shape }}
            </span>
            <span class="text-lg sm:text-xl font-extrabold leading-snug">
              {{ opt }}
            </span>
          </button>
        </div>
      </main>

      <!-- PLAYER RELAY RACING (Quizlet Live Cooperative Mode) -->
      <main
        v-else-if="state.phase === 'RELAY_RACING' && state.relay"
        class="flex-1 max-w-xl w-full mx-auto p-4 flex flex-col gap-4"
      >
        <!-- Team progress bar -->
        <div
          v-if="state.team"
          class="rounded-2xl border-2 p-3.5 bg-elevated/40 flex flex-col gap-2"
          :style="{ borderColor: state.team.color }"
        >
          <div class="flex items-center justify-between text-sm font-black">
            <span class="flex items-center gap-1.5">
              <span class="text-lg">{{ state.team.emoji }}</span>
              <span class="text-highlighted">{{ state.team.name }}</span>
            </span>
            <div class="flex items-center gap-2">
              <span
                v-if="state.relay.streak >= 2"
                class="text-amber-500"
              >🔥{{ state.relay.streak }}</span>
              <span class="font-mono text-highlighted">
                {{ state.relay.score }} / {{ state.relay.target }}
              </span>
            </div>
          </div>
          <div class="h-3 rounded-full bg-default overflow-hidden">
            <div
              class="h-full rounded-full transition-all duration-300"
              :style="{
                width: `${Math.max(3, Math.min(100, (state.relay.score / Math.max(1, state.relay.target)) * 100))}%`,
                backgroundColor: state.team.color
              }"
            />
          </div>
        </div>

        <!-- Wrong-answer brief flash -->
        <div
          v-if="state.relay.waitingNext && state.relay.lastEvent?.type === 'wrong'"
          class="flex-1 rounded-2xl bg-rose-600 text-white p-6 flex flex-col items-center justify-center text-center gap-3 shadow-md"
        >
          <UIcon
            name="i-lucide-alert-circle"
            class="size-12"
          />
          <p class="text-xl font-black">
            {{ t('vocabLive.relayWrongBy', { name: state.relay.lastEvent.byName }) }}
          </p>
          <p class="text-sm opacity-90">
            {{ t('vocabLive.correctAnswerWas') }}:
          </p>
          <p class="text-2xl font-black bg-black/20 px-4 py-2 rounded-xl">
            {{ state.relay.lastEvent.correctText }}
          </p>
        </div>

        <!-- Active Relay Question & My Phone's Unique Cards -->
        <template v-else>
          <div class="rounded-2xl border border-default bg-elevated/50 p-5 text-center flex flex-col items-center gap-2">
            <template v-if="state.relay.promptKind === 'AUDIO_TO_WORD'">
              <UButton
                icon="i-lucide-volume-2"
                :label="t('vocabLive.playAudio')"
                size="lg"
                color="primary"
                class="rounded-full"
                @click="speakWord(state.relay.audioTerm)"
              />
            </template>
            <template v-else>
              <p class="text-2xl sm:text-3xl font-black text-highlighted leading-snug">
                {{ state.relay.prompt }}
              </p>
              <p
                v-if="state.relay.subPrompt"
                class="text-xs text-muted"
              >
                {{ state.relay.subPrompt }}
              </p>
            </template>
          </div>

          <p class="text-xs text-center font-semibold text-muted flex items-center justify-center gap-1.5">
            <UIcon
              name="i-lucide-messages-square"
              class="size-4 text-primary shrink-0"
            />
            <span>{{ t('vocabLive.relayTalkHint') }}</span>
          </p>

          <div class="grid grid-cols-1 gap-2.5">
            <button
              v-for="(opt, idx) in state.relay.options"
              :key="`${state.relay.roundId}:${idx}`"
              type="button"
              :disabled="submitting"
              class="rounded-2xl border-2 border-default bg-default hover:border-primary hover:bg-primary/5 active:scale-[0.98] p-4 text-center text-lg font-extrabold text-highlighted transition cursor-pointer shadow-xs"
              data-testid="live-relay-option"
              @click="submitRelay(opt)"
            >
              {{ opt }}
            </button>
          </div>
        </template>
      </main>

      <!-- PLAYER FINISHED SCREEN -->
      <main
        v-else-if="state.phase === 'FINISHED'"
        class="flex-1 max-w-md w-full mx-auto p-5 flex flex-col items-center justify-center text-center gap-5"
      >
        <span class="text-6xl">
          {{ (state.config?.mode !== 'CLASSIC' ? myTeamRank : state.me?.rank) === 1 ? '🏆' : '🎉' }}
        </span>

        <div class="flex flex-col gap-1">
          <h2 class="text-3xl font-black text-highlighted">
            {{ t('vocabLive.gameFinished') }}
          </h2>
          <p
            v-if="state.config?.mode !== 'CLASSIC' && state.team && myTeamRank"
            class="text-lg font-bold text-primary"
          >
            {{ state.team.emoji }} {{ state.team.name }} · #{{ myTeamRank }}
          </p>
          <p
            v-else-if="state.me"
            class="text-lg font-bold text-primary"
          >
            {{ t('vocabLive.finalRank', { rank: state.me.rank, total: state.playerCount ?? 0 }) }}
          </p>
        </div>

        <div
          v-if="state.me"
          class="w-full grid grid-cols-3 gap-2.5"
        >
          <div class="rounded-2xl border border-default bg-elevated/40 p-3">
            <p class="text-xs text-muted">
              {{ t('vocabLive.score') }}
            </p>
            <p class="font-mono text-xl font-black text-highlighted">
              {{ state.me.score }}
            </p>
          </div>
          <div class="rounded-2xl border border-default bg-elevated/40 p-3">
            <p class="text-xs text-muted">
              {{ t('vocabLive.accuracy') }}
            </p>
            <p class="font-mono text-xl font-black text-highlighted">
              {{ myAccuracy }}%
            </p>
          </div>
          <div class="rounded-2xl border border-default bg-elevated/40 p-3">
            <p class="text-xs text-muted">
              {{ t('vocabLive.bestStreak') }}
            </p>
            <p class="font-mono text-xl font-black text-amber-500">
              🔥{{ state.me.bestStreak }}
            </p>
          </div>
        </div>

        <UBadge
          v-if="(state.me?.xpAwarded ?? 0) > 0"
          :label="`+${state.me?.xpAwarded} XP`"
          icon="i-lucide-sparkles"
          color="success"
          variant="soft"
          size="lg"
        />

        <p class="text-xs text-muted max-w-xs">
          {{ t('vocabLive.stayForRematch') }}
        </p>

        <UButton
          :label="t('vocabLive.leaveGame')"
          to="/play"
          color="neutral"
          variant="outline"
        />
      </main>
    </template>
  </div>
</template>
