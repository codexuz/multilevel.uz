<script setup lang="ts">
import type { VocabLiveConfig } from '#shared/utils/vocab-live'
import { grammarAnswerReady, type GrammarLiveMine, type GrammarLiveView, type LiveSource } from '#shared/utils/live-grammar'
import { isLiveAvatar, randomLiveAvatar } from '#shared/utils/live-avatars'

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
  source?: LiveSource
  deckTitle: string
  mode: VocabLiveConfig['mode']
  phase: string
  playerCount: number
  maxPlayers: number
  locked: boolean
  lateJoin: boolean
  classMode: { groupName: string } | null
}
type LiveTeam = { id: string, name: string, emoji: string, color: string }

interface PlayerState {
  role?: 'player'
  kicked?: boolean
  pin?: string
  deckTitle?: string
  config?: VocabLiveConfig
  phase: 'LOBBY' | 'COUNTDOWN' | 'QUESTION' | 'REVEAL' | 'LEADERBOARD' | 'RELAY_RACING' | 'FINISHED'
  playerCount?: number
  serverNow?: number
  groupName?: string | null
  locked?: boolean
  phaseEndsAt?: number
  phaseDurationMs?: number
  paused?: boolean
  pausedRemainingMs?: number
  double?: boolean
  teamChoices?: Array<LiveTeam & { count: number }>
  leaderboard?: Array<{ id: string, name: string, avatar?: string | null, score: number, rank: number, rankDelta: number }>
  source?: LiveSource
  /** A grammar game's question in play, and my answer to it. */
  grammar?: GrammarLiveView | null
  myGrammar?: GrammarLiveMine | null
  me?: {
    id: string
    name: string
    avatar?: string | null
    score: number
    streak: number
    bestStreak: number
    correct: number
    wrong: number
    xpAwarded: number
    rank: number
    rankDelta?: number
    accuracy?: number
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
    target: number | null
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

// ---- my avatar (shared/utils/live-avatars.ts): picked when joining, changed in the lobby ----
const AVATAR_KEY = 'live-avatar'
const avatar = ref<string | null>(null)
const avatarOpen = ref(false)
onMounted(() => {
  let saved: string | null = null
  try { saved = localStorage.getItem(AVATAR_KEY) } catch {}
  avatar.value = isLiveAvatar(saved) ? saved : randomLiveAvatar()
})
watch(avatar, (v) => {
  if (!v) return
  try { localStorage.setItem(AVATAR_KEY, v) } catch {}
})
/** In the game: another avatar for me (the room hears of it at once). */
async function changeAvatar(id: string | null) {
  if (!id || !session.value || id === state.value?.me?.avatar) return
  try {
    await $fetch(`/api/vocab/live/${encodeURIComponent(pin.value)}/avatar`, {
      method: 'POST',
      body: { playerId: session.value.playerId, token: session.value.token, avatar: id }
    })
  } catch (e) {
    toast.add({ title: t('vocabLive.error'), description: errorMessage(e), color: 'error' })
  }
}
watch(avatar, (id) => {
  if (state.value && state.value.phase !== 'FINISHED') void changeAvatar(id)
})

// ---- a grammar question: my answer while I make it, then sent ----
const grammarDraft = ref<unknown>(null)
watch(() => [state.value?.grammar?.index, state.value?.phase === 'QUESTION'], () => {
  if (!state.value?.myGrammar) grammarDraft.value = null
})
const grammarReady = computed(() => grammarAnswerReady(grammarDraft.value))
async function submitGrammar(answer: unknown) {
  if (!session.value || !state.value || state.value.phase !== 'QUESTION' || state.value.myGrammar || submitting.value) return
  if (!grammarAnswerReady(answer)) return
  submitting.value = true
  try {
    await $fetch(`/api/vocab/live/${encodeURIComponent(pin.value)}/answer`, {
      method: 'POST',
      body: { playerId: session.value.playerId, token: session.value.token, answer }
    })
  } catch (e) {
    toast.add({ title: t('vocabLive.error'), description: errorMessage(e), color: 'error' })
  } finally {
    submitting.value = false
  }
}
/** A true/false tile's words. */
const tfLabel = (v: string) => (v === 'TRUE' ? t('vocabLive.true') : v === 'FALSE' ? t('vocabLive.false') : t('quiz.notGiven'))

function forgetSession() {
  if (!import.meta.client) return
  try { localStorage.removeItem(storageKey.value) } catch {}
}

watch(me, (u) => {
  if (u?.name && !nickname.value) nickname.value = u.name
}, { immediate: true })

const remainingMs = computed(() => {
  const s = state.value
  if (!s) return 0
  if (s.paused) return s.pausedRemainingMs ?? 0
  if (!s.phaseEndsAt) return 0
  return Math.max(0, s.phaseEndsAt - (nowMs.value + clockOffset.value))
})

const remainingSec = computed(() => Math.ceil(remainingMs.value / 1000))

const timerPct = computed(() => {
  const total = state.value?.phaseDurationMs ?? 0
  return total ? Math.max(0, Math.min(100, (remainingMs.value / total) * 100)) : 0
})
const clockText = (ms: number) => {
  const sec = Math.ceil(ms / 1000)
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
}
const choosing = ref<string | null>(null)
async function chooseTeam(teamId: string) {
  if (!session.value) return
  choosing.value = teamId
  try {
    await $fetch(`/api/vocab/live/${encodeURIComponent(pin.value)}/team`, { method: 'POST', body: { playerId: session.value.playerId, token: session.value.token, teamId } })
  } catch (e) {
    toast.add({ title: t('vocabLive.error'), description: errorMessage(e), color: 'error' })
  } finally {
    choosing.value = null
  }
}
const loginTo = computed(() => `/login?redirect=${encodeURIComponent(`/play/${pin.value}`)}`)

const myTeamRank = computed(() => {
  if (!state.value?.team || !state.value.teams?.length) return null
  const idx = state.value.teams.findIndex(tm => tm.id === state.value!.team!.id)
  return idx >= 0 ? idx + 1 : null
})

// ---- motion: the score counter, the standings shuffle (composables/useStandingsShuffle.ts) ----
/** My score when the question started: the leaderboard card rolls up from it. */
const myScoreBefore = ref(0)
const { stage: boardStage, shown: boardShown } = useStandingsShuffle({
  rows: () => state.value?.leaderboard ?? [],
  active: () => state.value?.phase === 'LEADERBOARD',
  limit: 10,
  holdMs: 1100,
  onShuffle: (moved) => {
    if (moved) playLiveSound('swoosh', muted.value)
  }
})
/** Where I stood before this question (the server says how far I climbed). */
const myRankBefore = computed(() => (state.value?.me?.rank ?? 0) + Math.max(0, state.value?.me?.rankDelta ?? 0))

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
    if (import.meta.client) forgetSession()
    es?.close()
    es = null
    return
  }

  // Feedback sounds on reveal / relay events / finish
  if (prev && prev.phase !== 'QUESTION' && next.phase === 'QUESTION') myScoreBefore.value = next.me?.score ?? 0
  if (prev && prev.phase !== 'REVEAL' && next.phase === 'REVEAL') {
    if (next.myAnswer?.correct === true) {
      playLiveSound('correct', muted.value)
      fireConfetti({ count: 90, origin: { x: 0.5, y: 0.3 }, spread: 100, power: 13 })
    } else if (next.myAnswer?.correct === false) {
      playLiveSound('wrong', muted.value)
    }
  }
  if (next.phase === 'RELAY_RACING' && next.relay?.lastEvent && next.relay.lastEvent.at > lastRelayEventAt) {
    lastRelayEventAt = next.relay.lastEvent.at
    playLiveSound(next.relay.lastEvent.type === 'correct' ? 'correct' : 'wrong', muted.value)
  }
  if (prev && prev.phase !== 'FINISHED' && next.phase === 'FINISHED') {
    playLiveSound('podium', muted.value)
    const place = next.config?.mode !== 'CLASSIC' && next.team && next.teams?.length
      ? next.teams.findIndex(tm => tm.id === next.team!.id) + 1
      : next.me?.rank ?? 0
    if (place >= 1 && place <= 3) {
      fireConfetti({ cannons: true, count: 200 })
      setTimeout(() => fireConfetti({ count: 100, origin: { x: 0.5, y: 0.35 }, spread: 140 }), 600)
    } else {
      fireConfetti({ count: 70, origin: { x: 0.5, y: 0.35 }, spread: 90, power: 12 })
    }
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
        if (import.meta.client) forgetSession()
        session.value = null
        state.value = null
        return
      }
      reconnectTimer = setTimeout(() => {
        if (session.value) connectStream(session.value)
      }, 2000)
    } catch {
      // Room ended or session invalidated — clear saved session so user sees clean error
      if (import.meta.client) forgetSession()
      session.value = null
      roomError.value = t('vocabLive.roomNotFound')
    }
  }
}

async function joinRoom() {
  const cleanName = preview.value?.classMode ? (me.value?.name ?? '') : nickname.value.trim()
  if (!cleanName && !preview.value?.classMode) return
  joining.value = true
  try {
    const res = await $fetch<{ pin: string, playerId: string, token: string, name: string }>(`/api/vocab/live/${encodeURIComponent(pin.value)}/join`, {
      method: 'POST',
      body: { name: cleanName, avatar: avatar.value }
    })
    session.value = { playerId: res.playerId, token: res.token, name: res.name }
    if (import.meta.client) {
      try { localStorage.setItem(storageKey.value, JSON.stringify({ ...session.value, savedAt: Date.now() })) } catch {}
    }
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
    // A seat kept in this browser (a refresh, a closed tab, a lost connection): take it back.
    const raw = localStorage.getItem(storageKey.value)
    if (raw) {
      const saved = JSON.parse(raw) as { playerId?: string, token?: string, name?: string, savedAt?: number }
      if (saved.savedAt && Date.now() - saved.savedAt > 4 * 3600_000) forgetSession()
      else if (saved.playerId && saved.token && saved.name) {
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

        <UAlert
          v-if="preview?.locked"
          icon="i-lucide-lock"
          color="warning"
          variant="subtle"
          :title="t('vocabLive.lockedJoin')"
        />
        <UAlert
          v-else-if="preview && preview.phase !== 'LOBBY' && !preview.lateJoin"
          icon="i-lucide-clock"
          color="warning"
          variant="subtle"
          :title="t('vocabLive.startedJoin')"
        />
        <!-- Class mode: the group's students join with their own account -->
        <UCard
          v-if="preview?.classMode"
          class="shadow-sm"
        >
          <div class="flex flex-col items-center gap-3 text-center">
            <UIcon
              name="i-lucide-users"
              class="size-8 text-primary"
            />
            <p class="text-sm text-muted">
              {{ t('vocabLive.classJoinText', { group: preview.classMode.groupName }) }}
            </p>
            <div class="w-full text-start flex flex-col gap-2">
              <p class="text-sm font-bold text-highlighted">
                {{ t('vocabLive.pickAvatar') }}
              </p>
              <GameAvatarPicker v-model="avatar" />
            </div>
            <UButton
              v-if="me"
              :label="t('vocabLive.joinAs', { name: me.name || '…' })"
              icon="i-lucide-play"
              size="xl"
              block
              :loading="joining"
              data-testid="live-join-submit"
              @click="joinRoom"
            />
            <UButton
              v-else
              :to="loginTo"
              :label="t('vocabLive.signInToJoin')"
              icon="i-lucide-log-in"
              size="xl"
              block
            />
          </div>
        </UCard>
        <UCard
          v-else
          class="shadow-sm"
        >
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
            <UFormField :label="t('vocabLive.pickAvatar')">
              <GameAvatarPicker v-model="avatar" />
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
          <GameAvatar
            :id="state.me?.avatar"
            :name="state.me?.name"
            size="sm"
          />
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
            color="primary"
            variant="soft"
            class="font-mono font-black"
            data-testid="play-score"
          >
            <GameCountUp
              :value="state.me?.score ?? 0"
              :duration="900"
            />
          </UBadge>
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
      <div
        v-if="state.paused && state.phase !== 'LOBBY' && state.phase !== 'FINISHED'"
        class="bg-warning/15 text-amber-800 dark:text-amber-200 text-center text-sm font-extrabold py-2 flex items-center justify-center gap-2"
      >
        <UIcon
          name="i-lucide-pause"
          class="size-4"
        />{{ t('vocabLive.pausedPlayer') }}
      </div>

      <!-- PLAYER LOBBY -->
      <main
        v-if="state.phase === 'LOBBY'"
        class="flex-1 flex flex-col items-center justify-center p-5 text-center gap-5 max-w-md w-full mx-auto"
      >
        <div class="relative">
          <GameAvatar
            :id="state.me?.avatar"
            :name="state.me?.name"
            size="xl"
          />
          <span class="absolute -bottom-1 -end-1 grid place-items-center size-8 rounded-full bg-emerald-500 text-white ring-4 ring-default">
            <UIcon
              name="i-lucide-check"
              class="size-4"
            />
          </span>
        </div>

        <div class="flex flex-col gap-1">
          <h2 class="text-2xl font-black text-highlighted">
            {{ t('vocabLive.youAreIn') }}
          </h2>
          <p class="text-sm text-muted">
            {{ t('vocabLive.watchScreen') }}
          </p>
        </div>

        <div class="w-full flex flex-col items-center gap-3">
          <UButton
            :label="avatarOpen ? t('vocabLive.avatarDone') : t('vocabLive.changeAvatar')"
            :icon="avatarOpen ? 'i-lucide-check' : 'i-lucide-smile-plus'"
            color="neutral"
            variant="outline"
            size="sm"
            data-testid="change-avatar"
            @click="avatarOpen = !avatarOpen"
          />
          <GameAvatarPicker
            v-if="avatarOpen"
            v-model="avatar"
            class="w-full"
          />
        </div>

        <!-- Students choose their team -->
        <div
          v-if="state.teamChoices?.length"
          class="w-full flex flex-col gap-2"
          data-testid="live-team-choices"
        >
          <p class="text-sm font-extrabold text-highlighted">
            {{ state.team ? t('vocabLive.changeTeam') : t('vocabLive.pickTeam') }}
          </p>
          <div class="grid grid-cols-2 gap-2">
            <button
              v-for="tm in state.teamChoices"
              :key="tm.id"
              type="button"
              class="rounded-2xl border-2 p-3 flex flex-col items-center gap-1 cursor-pointer transition active:scale-[0.98]"
              :class="state.team?.id === tm.id ? 'bg-primary/10' : 'bg-default hover:bg-elevated'"
              :style="{ borderColor: tm.color }"
              :disabled="!!choosing"
              @click="chooseTeam(tm.id)"
            >
              <span class="text-2xl">{{ tm.emoji }}</span>
              <span class="font-extrabold text-highlighted text-sm">{{ tm.name }}</span>
              <span class="text-xs text-muted">{{ t('vocabLive.inTeam', { n: tm.count }) }}</span>
            </button>
          </div>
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

      <!-- COUNTDOWN -->
      <main
        v-else-if="state.phase === 'COUNTDOWN'"
        class="flex-1 flex flex-col items-center justify-center gap-3 p-5 text-center"
      >
        <p class="text-sm font-extrabold text-muted">
          {{ t('vocabLive.questionOf', { n: (state.questionIndex ?? 0) + 1, total: state.totalQuestions ?? 0 }) }}
        </p>
        <span
          v-if="state.double"
          class="text-xl font-black text-amber-500"
        >{{ t('vocabLive.doublePoints') }}</span>
        <span class="text-8xl font-black text-primary tabular-nums">{{ remainingSec || 1 }}</span>
        <p class="font-bold text-muted">
          {{ t('vocabLive.getReady') }}
        </p>
      </main>

      <!-- LEADERBOARD between questions -->
      <main
        v-else-if="state.phase === 'LEADERBOARD'"
        class="flex-1 max-w-md w-full mx-auto p-5 flex flex-col gap-4"
      >
        <div
          v-if="state.me"
          class="rounded-2xl bg-primary text-inverted p-5 text-center flex flex-col gap-1 shadow-md animate-[game-pop_550ms_ease-out_both]"
          data-testid="play-place"
        >
          <GameAvatar
            :id="state.me.avatar"
            :name="state.me.name"
            size="lg"
            class="mx-auto"
          />
          <p class="text-sm font-bold opacity-90">
            {{ t('vocabLive.yourPlace') }}
          </p>
          <p class="text-5xl font-black">
            #<GameCountUp
              :value="state.me.rank"
              :from="myRankBefore"
              :delay="1100"
              :duration="700"
            />
          </p>
          <p
            v-if="(state.me.rankDelta ?? 0) > 0"
            class="text-sm font-extrabold animate-[game-pop_450ms_ease-out_1800ms_both]"
          >
            {{ t('vocabLive.movedUp', { n: state.me.rankDelta }) }}
          </p>
          <p class="font-mono font-black text-lg">
            <GameCountUp
              :value="state.me.score"
              :from="Math.min(myScoreBefore, state.me.score)"
              :delay="1100"
              @start="playCountTicks($event, muted)"
            /> {{ t('vocabLive.pts') }}
          </p>
        </div>
        <TransitionGroup
          tag="ol"
          name="standings"
          class="relative flex flex-col gap-1.5"
        >
          <li
            v-for="(r, i) in boardShown"
            :key="r.row.id"
            class="rounded-xl border px-3 py-2 flex items-center gap-2 bg-default animate-[game-slide_450ms_cubic-bezier(0.34,1.3,0.5,1)_both]"
            :class="r.row.id === state.me?.id ? 'border-primary bg-primary/5' : 'border-default'"
            :style="{ animationDelay: `${i * 70}ms` }"
          >
            <span class="font-mono font-black text-muted w-7">#{{ boardStage === 'before' ? i + 1 : r.row.rank }}</span>
            <GameAvatar
              :id="r.row.avatar"
              :name="r.row.name"
              size="sm"
            />
            <span class="font-bold text-highlighted flex-1 truncate">{{ r.row.name }}</span>
            <span
              v-if="boardStage === 'after' && r.row.rankDelta > 0"
              class="text-xs font-black text-success flex items-center animate-[game-pop_400ms_ease-out_600ms_both]"
            ><UIcon
              name="i-lucide-arrow-up"
              class="size-3.5"
            />{{ r.row.rankDelta }}</span>
            <GameCountUp
              :value="r.score"
              :from="r.from"
              :duration="1000"
              class="font-mono font-black text-primary"
            />
          </li>
        </TransitionGroup>
      </main>

      <!-- PLAYER GRAMMAR QUESTION / REVEAL: every exercise type, answered as in practice -->
      <main
        v-else-if="(state.phase === 'QUESTION' || state.phase === 'REVEAL') && state.grammar"
        class="flex-1 max-w-2xl w-full mx-auto p-4 flex flex-col gap-4"
        data-testid="play-grammar"
      >
        <div class="flex items-center justify-between gap-3 text-xs font-bold text-muted">
          <span class="min-w-0 truncate">{{ (state.questionIndex ?? 0) + 1 }} / {{ state.totalQuestions }} · {{ state.grammar.gameTitle }}<span
            v-if="state.double"
            class="ms-2 text-amber-500"
          >{{ t('vocabLive.doublePoints') }}</span></span>
          <span
            v-if="state.phase === 'QUESTION'"
            class="font-mono text-base font-black shrink-0"
            :class="remainingSec <= 4 ? 'text-rose-500' : 'text-primary'"
          >{{ remainingSec }}s</span>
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

        <!-- How I did -->
        <div
          v-if="state.phase === 'REVEAL'"
          class="rounded-2xl p-5 text-center text-white flex flex-col items-center gap-2 shadow-md"
          :class="state.myAnswer?.correct
            ? 'bg-emerald-600 animate-[game-pop_550ms_ease-out_both]'
            : (state.myGrammar?.points ?? 0) > 0
              ? 'bg-amber-500 animate-[game-pop_550ms_ease-out_both]'
              : 'bg-rose-600 animate-[game-pop_450ms_ease-out_both,game-shake_400ms_ease-in-out_450ms]'"
          data-testid="play-reveal"
        >
          <UIcon
            :name="state.myAnswer?.correct ? 'i-lucide-check-circle-2' : (state.myGrammar?.points ?? 0) > 0 ? 'i-lucide-circle-dot' : 'i-lucide-x-circle'"
            class="size-12"
          />
          <p class="text-2xl font-black">
            {{ state.myAnswer?.correct ? t('vocabLive.correct') : (state.myGrammar?.points ?? 0) > 0 ? t('vocabLive.partlyRight') : state.myAnswer ? t('vocabLive.incorrect') : t('vocabLive.timeUp') }}
          </p>
          <p
            v-if="(state.myGrammar?.points ?? 0) > 0"
            class="text-lg font-mono font-extrabold"
          >
            +<GameCountUp
              :value="state.myGrammar?.points ?? 0"
              :from="0"
              :delay="350"
              :duration="800"
              @start="playCountTicks($event, muted)"
            /> {{ t('vocabLive.pts') }}
          </p>
          <UBadge
            v-if="state.me"
            :label="t('vocabLive.currentRank', { rank: state.me.rank, total: state.playerCount ?? 0 })"
            color="neutral"
            variant="solid"
            class="mt-1"
          />
        </div>

        <!-- Sent: waiting for the rest -->
        <div
          v-if="state.phase === 'QUESTION' && state.myGrammar"
          class="flex-1 flex flex-col items-center justify-center gap-3 py-10 text-center"
        >
          <span class="grid place-items-center size-16 rounded-full bg-primary/10 text-primary">
            <UIcon
              name="i-lucide-send"
              class="size-8"
            />
          </span>
          <p class="font-extrabold text-highlighted text-lg">
            {{ t('vocabLive.answerLocked') }}
          </p>
          <p class="text-sm text-muted">
            {{ t('vocabLive.waitingOthers') }}
          </p>
        </div>

        <!-- A tap question: the tiles -->
        <template v-else-if="state.phase === 'QUESTION' && state.grammar.choices">
          <div class="rounded-2xl border border-default bg-elevated/50 p-5 text-center flex flex-col items-center gap-2">
            <p
              v-if="state.grammar.question.prompt"
              class="text-xl sm:text-2xl font-black text-highlighted leading-snug text-pretty"
            >
              {{ state.grammar.question.prompt }}
            </p>
            <p
              v-if="state.grammar.question.context"
              class="text-base font-semibold text-toned"
            >
              {{ state.grammar.question.context }}
            </p>
            <img
              v-if="state.grammar.question.imageRef"
              :src="mediaUrl(state.grammar.question.imageRef)"
              alt=""
              class="max-h-44 rounded-xl object-contain"
            >
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
            <button
              v-for="(c, idx) in state.grammar.choices"
              :key="c.value"
              type="button"
              :disabled="submitting || !!state.paused"
              class="rounded-2xl p-5 text-start flex items-center gap-3.5 shadow-sm transition cursor-pointer min-h-20"
              :class="[KAHOOT_TILES[idx % 4]!.bg, KAHOOT_TILES[idx % 4]!.hover]"
              data-testid="live-answer-tile"
              @click="submitGrammar(c.value)"
            >
              <span class="grid place-items-center size-10 rounded-xl bg-black/20 shrink-0">
                <GameTileShape
                  :index="idx"
                  class="size-5"
                />
              </span>
              <img
                v-if="c.imageRef"
                :src="mediaUrl(c.imageRef)"
                alt=""
                class="size-14 rounded-lg object-cover bg-white/20"
              >
              <span class="text-lg font-extrabold leading-snug">{{ state.grammar.type === 'TRUE_FALSE' ? tfLabel(c.value) : c.text }}</span>
            </button>
          </div>
        </template>

        <!-- Any other exercise: answer it, then send -->
        <template v-else-if="state.phase === 'QUESTION'">
          <LmsQuestionPlayer
            :key="state.grammar.question.id"
            v-model="grammarDraft"
            :question="state.grammar.question"
            :index="state.questionIndex ?? 0"
            hide-points
            :disabled="!!state.paused"
          />
          <UButton
            :label="t('vocabLive.sendAnswer')"
            icon="i-lucide-send"
            size="xl"
            block
            :loading="submitting"
            :disabled="!grammarReady || !!state.paused"
            class="sticky bottom-3 shadow-lg"
            data-testid="play-grammar-send"
            @click="submitGrammar(grammarDraft)"
          />
        </template>

        <!-- The answer shown: my answer marked, or the right one -->
        <template v-else-if="state.phase === 'REVEAL'">
          <LmsQuestionPlayer
            v-if="state.myGrammar"
            :key="`r-${state.grammar.question.id}`"
            :question="state.grammar.question"
            :index="state.questionIndex ?? 0"
            :model-value="state.myGrammar.answer"
            :grade="state.myGrammar.grade"
            hide-points
            hide-feedback
            disabled
          />
          <div
            v-else-if="state.grammar.answerLines?.length"
            class="rounded-2xl border border-default bg-elevated/40 p-4 flex flex-col gap-1.5"
          >
            <p class="text-xs font-extrabold text-muted">
              {{ t('vocabLive.correctAnswerWas') }}
            </p>
            <p
              v-for="(line, li) in state.grammar.answerLines"
              :key="li"
              class="font-bold text-highlighted"
            >
              {{ state.grammar.type === 'TRUE_FALSE' ? tfLabel(line) : line }}
            </p>
          </div>
        </template>
      </main>

      <!-- PLAYER QUESTION / REVEAL (CLASSIC & TEAM_BATTLE) -->
      <main
        v-else-if="(state.phase === 'QUESTION' || state.phase === 'REVEAL') && state.question"
        class="flex-1 max-w-2xl w-full mx-auto p-4 flex flex-col gap-4"
      >
        <!-- Progress & timer -->
        <div class="flex items-center justify-between text-xs font-bold text-muted">
          <span>{{ (state.questionIndex ?? 0) + 1 }} / {{ state.totalQuestions }}<span
            v-if="state.double"
            class="ms-2 text-amber-500"
          >{{ t('vocabLive.doublePoints') }}</span></span>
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
          :class="state.myAnswer?.correct ? 'bg-emerald-600 animate-[game-pop_550ms_ease-out_both]' : 'bg-rose-600 animate-[game-pop_450ms_ease-out_both,game-shake_400ms_ease-in-out_450ms]'"
          data-testid="play-reveal"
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
            +<GameCountUp
              :value="state.myAnswer.points ?? 0"
              :from="0"
              :delay="350"
              :duration="800"
              @start="playCountTicks($event, muted)"
            /> {{ t('vocabLive.pts') }}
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
            class="size-16 rounded-2xl grid place-items-center shadow-md animate-pulse"
            :class="KAHOOT_TILES[state.myAnswer.optionIndex % 4]!.bg"
          >
            <GameTileShape
              :index="state.myAnswer.optionIndex"
              class="size-8"
            />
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
            :disabled="submitting || !!state.paused"
            class="rounded-2xl p-5 text-start flex items-center gap-3.5 shadow-sm transition cursor-pointer min-h-20"
            :class="[KAHOOT_TILES[idx % 4]!.bg, KAHOOT_TILES[idx % 4]!.hover]"
            data-testid="live-answer-tile"
            @click="submitKahoot(idx)"
          >
            <span class="grid place-items-center size-10 rounded-xl bg-black/20 shrink-0">
              <GameTileShape
                :index="idx"
                class="size-5"
              />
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
                {{ state.relay.score }}<template v-if="state.relay.target"> / {{ state.relay.target }}</template><template v-else-if="state.phaseEndsAt || state.paused"> · ⏱ {{ clockText(remainingMs) }}</template>
              </span>
            </div>
          </div>
          <div class="h-3 rounded-full bg-default overflow-hidden">
            <div
              class="h-full rounded-full transition-all duration-300"
              :style="{
                width: `${Math.max(3, Math.min(100, (state.relay.score / Math.max(1, state.relay.target ?? Math.max(10, state.relay.score))) * 100))}%`,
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
              :disabled="submitting || !!state.paused"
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
        <span class="text-6xl animate-[game-pop_700ms_ease-out_both]">
          {{ (state.config?.mode !== 'CLASSIC' ? myTeamRank : state.me?.rank) === 1 ? '🏆' : '🎉' }}
        </span>

        <div class="flex flex-col gap-1 animate-[game-rise_500ms_ease-out_250ms_both]">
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
          data-testid="play-final"
        >
          <div class="rounded-2xl border border-default bg-elevated/40 p-3 animate-[game-pop_550ms_ease-out_500ms_both]">
            <p class="text-xs text-muted">
              {{ t('vocabLive.score') }}
            </p>
            <p class="font-mono text-xl font-black text-highlighted">
              <GameCountUp
                :value="state.me.score"
                :from="0"
                :delay="700"
                :duration="1300"
                @start="playCountTicks($event, muted)"
              />
            </p>
          </div>
          <div class="rounded-2xl border border-default bg-elevated/40 p-3 animate-[game-pop_550ms_ease-out_650ms_both]">
            <p class="text-xs text-muted">
              {{ t('vocabLive.accuracy') }}
            </p>
            <p class="font-mono text-xl font-black text-highlighted">
              <GameCountUp
                :value="myAccuracy"
                :from="0"
                :delay="850"
              />%
            </p>
          </div>
          <div class="rounded-2xl border border-default bg-elevated/40 p-3 animate-[game-pop_550ms_ease-out_800ms_both]">
            <p class="text-xs text-muted">
              {{ t('vocabLive.bestStreak') }}
            </p>
            <p class="font-mono text-xl font-black text-amber-500">
              🔥<GameCountUp
                :value="state.me.bestStreak"
                :from="0"
                :delay="1000"
                :duration="600"
              />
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
