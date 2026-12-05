<script setup lang="ts">
import { renderSVG } from 'uqr'
import { LIVE_LIMITS, type LiveWordStat, type VocabLiveConfig } from '#shared/utils/vocab-live'
import type { GrammarLiveView, LiveSource } from '#shared/utils/live-grammar'
import type { LmsQuestionType } from '#shared/utils/lms'

/**
 * The host's screen for a live vocabulary game (made for a projector): the lobby with the PIN, QR
 * and the team builder; each question with its timer and the host's controls (pause, add time,
 * skip, going on by itself); the leaderboard between questions; the relay race; and the end with
 * the podium, the hardest words, a CSV of the results and a practice deck of the missed words.
 * Space moves on, P pauses.
 */
definePageMeta({ middleware: 'teacher', layout: 'game' })

const { t } = useI18n()
const route = useRoute()
const toast = useToast()
const { confirm } = useDialogs()
const pin = computed(() => String(route.params.pin ?? '').replace(/\s+/g, ''))

useSeoMeta({
  title: () => `${t('vocabLive.liveGame')} · ${formatLivePin(pin.value)}`,
  robots: 'noindex'
})

interface Team { id: string, name: string, emoji: string, color: string }
interface HostPlayer {
  id: string
  name: string
  avatarUrl: string | null
  avatar: string | null
  teamId: string | null
  team: Team | null
  score: number
  streak: number
  bestStreak: number
  correct: number
  wrong: number
  accuracy: number
  xpAwarded: number
  rank: number
  rankDelta: number
  connected: boolean
  answered: boolean
}
interface HostTeam extends Team {
  score: number
  totalScore?: number
  target?: number | null
  streak?: number
  bestStreak?: number
  mistakes?: number
  memberCount: number
  members: string[]
  lastEvent?: { type: 'correct' | 'wrong', byName: string, answer: string, correctText: string, at: number } | null
  winner?: boolean
}
type Phase = 'LOBBY' | 'COUNTDOWN' | 'QUESTION' | 'REVEAL' | 'LEADERBOARD' | 'RELAY_RACING' | 'FINISHED'
interface HostState {
  role: 'host'
  gameId: string
  pin: string
  source: LiveSource
  deckId: string | null
  grammarTopicId: string | null
  deckTitle: string
  groupName: string | null
  config: VocabLiveConfig
  phase: Phase
  locked: boolean
  phaseEndsAt: number
  phaseDurationMs: number
  paused: boolean
  pausedRemainingMs: number
  gameEndsAt: number
  serverNow: number
  playerCount: number
  connectedCount: number
  players: HostPlayer[]
  teamList: Team[]
  teams: HostTeam[]
  questionIndex: number
  totalQuestions: number
  double: boolean
  answeredCount: number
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
  /** A grammar game's question in play. */
  grammar: GrammarLiveView | null
  /** A grammar game: the topic's questions by exercise type. */
  grammarTypeCounts: Partial<Record<LmsQuestionType, number>> | null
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
const settingsOpen = ref(false)

let es: EventSource | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let tickInterval: ReturnType<typeof setInterval> | null = null
let lastSpokenKey = ''
let lastTickSec = -1

const joinUrl = computed(() => (import.meta.client ? `${window.location.origin}/play/${pin.value}` : `/play/${pin.value}`))
const shortJoinHost = computed(() => (import.meta.client ? `${window.location.host}/play` : '/play'))
const qrSvg = computed(() => {
  if (!pin.value) return ''
  try { return renderSVG(joinUrl.value, { ecc: 'M' }) } catch { return '' }
})

// ---- the clock ----
const remainingMs = computed(() => {
  const s = state.value
  if (!s) return 0
  if (s.paused) return s.pausedRemainingMs
  if (!s.phaseEndsAt) return 0
  return Math.max(0, s.phaseEndsAt - (nowMs.value + clockOffset.value))
})
const remainingSec = computed(() => Math.ceil(remainingMs.value / 1000))
const timerPct = computed(() => {
  const s = state.value
  if (!s?.phaseDurationMs) return 0
  return Math.max(0, Math.min(100, (remainingMs.value / s.phaseDurationMs) * 100))
})
const hasDeadline = computed(() => !!state.value && (state.value.paused ? state.value.pausedRemainingMs > 0 : state.value.phaseEndsAt > 0))
const gameLeft = computed(() => {
  const s = state.value
  if (!s?.gameEndsAt) return null
  return Math.max(0, s.gameEndsAt - (nowMs.value + clockOffset.value))
})
const clock = (ms: number) => {
  const sec = Math.ceil(ms / 1000)
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
}

// ---- teams in the lobby ----
const isTeams = computed(() => !!state.value && state.value.config.mode !== 'CLASSIC')
const lobbyTeams = computed(() => (state.value?.teamList ?? []).map(tm => ({ ...tm, players: state.value!.players.filter(p => p.teamId === tm.id) })))
const unassigned = computed(() => (isTeams.value ? state.value!.players.filter(p => !p.teamId) : []))
const selected = ref<string[]>([])
const toggleSelect = (id: string) => {
  selected.value = selected.value.includes(id) ? selected.value.filter(x => x !== id) : [...selected.value, id]
}
watch(() => state.value?.players.map(p => p.id).join(), () => {
  const ids = new Set(state.value?.players.map(p => p.id) ?? [])
  selected.value = selected.value.filter(id => ids.has(id))
})
async function moveTo(teamId: string | null, ids = selected.value) {
  if (!ids.length) return
  await sendAction('move_player', { playerIds: ids, teamId })
  selected.value = []
}
let dragId: string | null = null
const onDragStart = (id: string) => { dragId = id }
async function onDrop(teamId: string | null) {
  const id = dragId
  dragId = null
  if (!id) return
  await moveTo(teamId, selected.value.includes(id) ? selected.value : [id])
}
const editing = ref<{ id: string, name: string, emoji: string } | null>(null)
const EMOJIS = ['🦁', '🦅', '🦊', '🐼', '🐺', '🐯', '🦜', '🐻', '🦈', '🦉', '🚀', '⚡', '🔥', '⭐', '🌈', '🍀', '🎯', '👑', '🐉', '🦄']
async function saveTeam() {
  const e = editing.value
  if (!e) return
  await sendAction('rename_team', { teamId: e.id, name: e.name, emoji: e.emoji })
  editing.value = null
}

const modeLabel = computed(() => {
  const m = state.value?.config.mode
  return m === 'RELAY' ? t('vocabLive.modeRelay') : m === 'TEAM_BATTLE' ? t('vocabLive.modeTeamBattle') : t('vocabLive.modeClassic')
})
const inGame = computed(() => !!state.value && !['LOBBY', 'FINISHED'].includes(state.value.phase))
// Pausing stops the clock (and Relay answers); while waiting on the host there is nothing to stop.
const canPause = computed(() => inGame.value && (hasDeadline.value || state.value!.phase === 'RELAY_RACING'))
const nextLabel = computed(() => {
  const s = state.value
  if (!s) return ''
  if (s.phase === 'COUNTDOWN') return t('vocabLive.startNow')
  if (s.phase === 'QUESTION') return t('vocabLive.revealNow')
  const last = s.questionIndex + 1 >= s.totalQuestions
  if (s.phase === 'REVEAL') return last ? t('vocabLive.showPodium') : s.config.showLeaderboard ? t('vocabLive.showLeaderboardNow') : t('vocabLive.nextQuestion')
  return t('vocabLive.nextQuestion')
})

const podiumEntries = computed(() => {
  const s = state.value
  if (!s) return []
  if (s.config.mode !== 'CLASSIC' && s.teams.length) {
    return s.teams.slice(0, 3).map((tm, i) => ({
      rank: i + 1,
      avatar: null as string | null,
      title: `${tm.emoji} ${tm.name}`,
      subtitle: tm.members.join(', '),
      score: tm.score,
      suffix: s.config.mode === 'RELAY' ? (tm.target ? ` / ${tm.target}` : '') : ` ${t('vocabLive.pts')}`
    }))
  }
  return s.players.slice(0, 3).map(p => ({ rank: p.rank, avatar: p.avatar, title: p.name, subtitle: `${p.correct}/${p.correct + p.wrong} · ${p.accuracy}%`, score: p.score, suffix: ` ${t('vocabLive.pts')}` }))
})
const podiumOrder = computed(() => {
  const e = podiumEntries.value
  return [e[1], e[0], e[2]].filter((x): x is NonNullable<typeof x> => !!x)
})

// ---- standings between questions: old order first, then the shuffle (composables/useStandingsShuffle.ts) ----
const standingRows = computed(() => {
  const s = state.value
  if (!s) return []
  if (s.config.mode === 'TEAM_BATTLE') {
    return s.teams.map((tm, i) => ({ id: tm.id, score: tm.score, rank: i + 1, name: tm.name, avatar: null as string | null, emoji: tm.emoji as string | null, color: tm.color as string | null, streak: 0, rankDelta: 0 }))
  }
  return s.players.map(p => ({ id: p.id, score: p.score, rank: p.rank, name: p.name, avatar: p.avatar ?? null, emoji: null as string | null, color: null as string | null, streak: p.streak, rankDelta: p.rankDelta }))
})
const SHUFFLE_COUNT_MS = 1100
const { stage: standingsStage, shown: standingsShown } = useStandingsShuffle({
  rows: () => standingRows.value,
  active: () => state.value?.phase === 'LEADERBOARD',
  snapshotWhen: () => state.value?.phase === 'QUESTION',
  limit: 5,
  onShuffle: (moved) => {
    if (moved) playLiveSound('swoosh', muted.value)
    playCountTicks(SHUFFLE_COUNT_MS, muted.value)
  }
})

// ---- the podium: third, second, then first rise on a drum beat; first brings the confetti ----
const podiumStep = ref(3)
/** When the podium is played out, the rest of the results wait for it. */
const finaleDelay = ref(0)
let podiumTimers: Array<ReturnType<typeof setTimeout>> = []
function podiumClimax() {
  playLiveSound('podium', muted.value)
  fireConfetti({ cannons: true, count: 220 })
  podiumTimers.push(setTimeout(() => fireConfetti({ count: 120, origin: { x: 0.5, y: 0.4 }, spread: 140 }), 500))
}
watch(() => state.value?.phase, (ph, was) => {
  podiumTimers.forEach(clearTimeout)
  podiumTimers = []
  if (ph !== 'FINISHED') return
  finaleDelay.value = 0
  if (!was || was === 'FINISHED') {
    podiumStep.value = 3
    return
  }
  if (prefersReducedMotion()) {
    podiumStep.value = 3
    playLiveSound('podium', muted.value)
    return
  }
  podiumStep.value = 0
  finaleDelay.value = 3600
  ;[700, 1900, 3300].forEach((at, i) => podiumTimers.push(setTimeout(() => {
    podiumStep.value = i + 1
    if (i < 2) playLiveSound('drum', muted.value)
    else podiumClimax()
  }, at)))
})
onBeforeUnmount(() => podiumTimers.forEach(clearTimeout))
/** Whether a podium place has risen yet (third first). */
const podiumUp = (rank: number) => podiumStep.value >= 4 - Math.min(3, rank)

function handleIncomingState(next: HostState) {
  const prev = state.value
  clockOffset.value = next.serverNow - Date.now()
  state.value = next
  loadError.value = null
  if (!prev) return
  if (next.phase === 'LOBBY' && next.playerCount > prev.playerCount) playLiveSound('join', muted.value)
  if (prev.phase !== 'REVEAL' && next.phase === 'REVEAL') playLiveSound('reveal', muted.value)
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
  es?.close()
  es = new EventSource(`/api/vocab/live/${encodeURIComponent(pin.value)}/stream?role=host`)
  es.onopen = () => { connected.value = true }
  es.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data) as { type?: string, state?: HostState }
      if (msg.type === 'state' && msg.state) handleIncomingState(msg.state)
    } catch {}
  }
  es.onerror = async () => {
    connected.value = false
    es?.close()
    es = null
    try {
      await $fetch(`/api/vocab/live/${encodeURIComponent(pin.value)}`)
      reconnectTimer = setTimeout(connectStream, 2000)
    } catch (e) {
      // A finished game is no longer found by PIN: keep its last screen.
      if (state.value?.phase === 'FINISHED') return
      loadError.value = errorMessage(e) || t('vocabLive.roomNotFound')
    }
  }
}

async function sendAction(action: string, extra?: Record<string, unknown>) {
  busyAction.value = action
  try {
    await $fetch(`/api/vocab/live/${encodeURIComponent(pin.value)}/action`, { method: 'POST', body: { action, ...extra } })
  } catch (e) {
    toast.add({ title: t('vocabLive.error'), description: errorMessage(e), color: 'error' })
  } finally {
    busyAction.value = null
  }
}
const setConfig = (config: Partial<VocabLiveConfig>) => sendAction('update_config', { config })

// ---- a grammar game in the lobby: which exercise types it asks (none listed = all) ----
const topicTypes = computed(() => Object.entries(state.value?.grammarTypeCounts ?? {})
  .filter(([, n]) => (n ?? 0) > 0).map(([tp]) => tp as LmsQuestionType))
/** Ticked but not yet sent: the server needs at least one type, so an empty choice waits here. */
const pendingNoTypes = ref(false)
const chosenTypes = computed<LmsQuestionType[]>({
  get: () => {
    if (pendingNoTypes.value) return []
    const set = state.value?.config.grammarTypes ?? []
    return set.length ? topicTypes.value.filter(tp => set.includes(tp)) : topicTypes.value
  },
  set: (types) => {
    pendingNoTypes.value = !types.length
    if (!types.length) return
    const counts = state.value?.grammarTypeCounts ?? {}
    const all = topicTypes.value.every(tp => types.includes(tp))
    // Every question of the chosen types, as when the game was set up.
    setConfig({ grammarTypes: all ? [] : types, questionCount: types.reduce((n, tp) => n + (counts[tp] ?? 0), 0) })
  }
})
/** The most questions the lobby may ask: the deck's cards are capped by the server, a grammar game's by its types. */
const lobbyMaxQuestions = computed(() => {
  const s = state.value
  if (!s?.grammarTypeCounts) return LIVE_LIMITS.questionCount[1]
  return Math.max(1, chosenTypes.value.reduce((n, tp) => n + (s.grammarTypeCounts?.[tp] ?? 0), 0))
})
watch(settingsOpen, (o) => { if (!o) pendingNoTypes.value = false })
async function endGame() {
  if (!await confirm({ title: t('vocabLive.endGameTitle'), description: t('vocabLive.endGameText'), confirmLabel: t('vocabLive.endGame'), color: 'error' })) return
  await sendAction('finish')
}
async function kick(p: HostPlayer) {
  if (!await confirm({ title: t('vocabLive.kickTitle', { name: p.name }), description: t('vocabLive.kickText'), confirmLabel: t('vocabLive.kick'), color: 'error' })) return
  await sendAction('kick', { playerId: p.id })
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
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen()
    else await document.exitFullscreen()
  } catch {}
}
const onFullscreenChange = () => { isFullscreen.value = !!document.fullscreenElement }

const isGrammar = computed(() => state.value?.source === 'GRAMMAR')
/** Where the game came from: the deck or the grammar topic in its studio. */
const backTo = computed(() => {
  const s = state.value
  if (!s) return '/teacher/library'
  return s.grammarTopicId ? `/teacher/grammar/${s.grammarTopicId}` : s.deckId ? `/teacher/vocabulary/${s.deckId}` : '/teacher/library'
})
const tfLabel = (v: string) => (v === 'TRUE' ? t('vocabLive.true') : v === 'FALSE' ? t('vocabLive.false') : t('quiz.notGiven'))
/** The results screen's actions, in the header's ⋯ menu. */
const resultsMenu = computed(() => {
  const s = state.value
  if (!s || s.phase !== 'FINISHED') return []
  return [[
    { label: t('vocabLive.playAgain'), icon: 'i-lucide-rotate-ccw', onSelect: () => sendAction('play_again') },
    { label: t('vocabLive.downloadCsv'), icon: 'i-lucide-download', to: `/api/vocab/live/games/${s.gameId}/results.csv`, external: true, download: true },
    ...(isGrammar.value
      ? []
      : practice.value
        ? [{ label: t('vocabLive.openPractice', { n: practice.value.cards }), icon: 'i-lucide-layers', to: `/teacher/vocabulary/${practice.value.deckId}` }]
        : [{ label: t('vocabLive.makePractice'), icon: 'i-lucide-layers', disabled: !s.hardestWords.some(w => w.wrong > 0), onSelect: () => makePracticeDeck() }])
  ], [
    { label: isGrammar.value ? t('vocabLive.backToTopic') : t('vocabLive.backToDeck'), icon: 'i-lucide-arrow-left', to: backTo.value }
  ]]
})

/** How the room did on a grammar question that is not a tap: right, partly right, wrong, no answer. */
const tallySegments = computed(() => {
  const tl = state.value?.grammar?.tally
  if (!tl) return []
  const total = Math.max(1, tl.correct + tl.partial + tl.wrong + tl.none)
  return [
    { key: 'correct', count: tl.correct, label: t('vocabLive.tallyRight'), bar: 'bg-emerald-500' },
    { key: 'partial', count: tl.partial, label: t('vocabLive.tallyPartly'), bar: 'bg-amber-500' },
    { key: 'wrong', count: tl.wrong, label: t('vocabLive.tallyWrong'), bar: 'bg-rose-500' },
    { key: 'none', count: tl.none, label: t('vocabLive.tallyNone'), bar: 'bg-dimmed' }
  ].map(x => ({ ...x, pct: Math.round((x.count / total) * 100) }))
})

function distPct(idx: number): number {
  const d = state.value?.distribution
  if (!d) return 0
  const total = d.reduce((a, b) => a + b, 0)
  return total ? Math.round(((d[idx] ?? 0) / total) * 100) : 0
}

// ---- after the game ----
const practice = ref<{ deckId: string, cards: number, groups: number } | null>(null)
async function makePracticeDeck() {
  if (!state.value) return
  busyAction.value = 'practice'
  try {
    practice.value = await $fetch<{ deckId: string, cards: number, groups: number }>(`/api/vocab/live/games/${state.value.gameId}/practice-deck`, { method: 'POST', body: {} })
    toast.add({ title: t('vocabLive.practiceMade', { n: practice.value.cards }), description: practice.value.groups ? t('vocabLive.practiceSet') : undefined, color: 'success' })
  } catch (e) {
    toast.add({ title: t('vocabLive.error'), description: errorMessage(e), color: 'error' })
  } finally {
    busyAction.value = null
  }
}
watch(() => state.value?.gameId, () => { practice.value = null })

function onKey(e: KeyboardEvent) {
  const target = e.target as HTMLElement | null
  if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return
  if (!inGame.value || settingsOpen.value) return
  if (e.code === 'Space' || e.key === 'ArrowRight') {
    e.preventDefault()
    if (state.value?.phase !== 'RELAY_RACING') void sendAction('next')
  } else if (e.key === 'p' || e.key === 'P') {
    void sendAction(state.value?.paused ? 'resume' : 'pause')
  }
}

const music = createGameMusicPlayer({ volume: 0.4 })
const desiredMusic = computed<{ track: GameMusicTrack | null, volume: number }>(() => {
  const s = state.value
  if (!s || s.paused) return { track: null, volume: 0.4 }
  if (s.phase === 'LOBBY' || s.phase === 'LEADERBOARD') return { track: 'lobby', volume: 0.36 }
  if (s.phase === 'COUNTDOWN') return { track: 'question', volume: 0.38 }
  if (s.phase === 'QUESTION') {
    const isAudioPrompt = s.question?.promptKind === 'AUDIO_TO_WORD'
    return { track: 'question', volume: isAudioPrompt ? 0.1 : 0.38 }
  }
  if (s.phase === 'RELAY_RACING') return { track: 'question', volume: 0.35 }
  return { track: null, volume: 0.4 }
})
watch([desiredMusic, muted], ([m, isMuted]) => {
  music.sync(m.track, isMuted, { volume: m.volume })
}, { immediate: true })

onMounted(() => {
  connectStream()
  document.addEventListener('fullscreenchange', onFullscreenChange)
  window.addEventListener('keydown', onKey)
  tickInterval = setInterval(() => {
    nowMs.value = Date.now()
    if (state.value?.phase === 'QUESTION' && !state.value.paused) {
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
  music.stop()
  if (reconnectTimer) clearTimeout(reconnectTimer)
  if (tickInterval) clearInterval(tickInterval)
  es?.close()
  if (import.meta.client) {
    document.removeEventListener('fullscreenchange', onFullscreenChange)
    window.removeEventListener('keydown', onKey)
  }
})

const countdownItems = computed(() => [0, 3, 5].map(s => ({ label: s ? t('vocabLive.secondsN', { n: s }) : t('vocabLive.off'), value: s })))
</script>

<template>
  <div class="min-h-dvh flex flex-col bg-default">
    <!-- Top bar -->
    <header class="sticky top-0 z-20 border-b border-default bg-default/90 backdrop-blur px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
      <div class="flex items-center gap-3 min-w-0">
        <UButton
          icon="i-lucide-arrow-left"
          color="neutral"
          variant="ghost"
          size="sm"
          :to="backTo"
          :aria-label="isGrammar ? t('vocabLive.backToTopic') : t('vocabLive.backToDeck')"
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
            <UBadge
              v-if="state?.groupName"
              :label="state.groupName"
              icon="i-lucide-users"
              color="neutral"
              variant="outline"
              size="sm"
              class="shrink-0 max-sm:hidden"
            />
          </div>
          <p class="text-xs text-muted flex items-center gap-2">
            <span>PIN <strong class="font-mono text-highlighted">{{ formatLivePin(pin) }}</strong></span>
            <span>·</span>
            <span>{{ t('vocabLive.playersOf', { n: state?.playerCount ?? 0, max: state?.config.maxPlayers ?? 0 }) }}</span>
            <span
              class="inline-block size-2 rounded-full"
              :class="connected ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'"
            />
            <span
              v-if="gameLeft != null && inGame"
              class="font-mono font-bold max-sm:hidden"
            >· ⏱ {{ clock(gameLeft) }}</span>
          </p>
        </div>
      </div>

      <div class="flex items-center gap-1 shrink-0">
        <UButton
          v-if="state && state.phase !== 'FINISHED'"
          :icon="state.locked ? 'i-lucide-lock' : 'i-lucide-lock-open'"
          :color="state.locked ? 'warning' : 'neutral'"
          variant="ghost"
          size="sm"
          :aria-label="state.locked ? t('vocabLive.unlock') : t('vocabLive.lock')"
          :title="state.locked ? t('vocabLive.unlock') : t('vocabLive.lock')"
          data-testid="live-lock"
          @click="sendAction(state.locked ? 'unlock' : 'lock')"
        />
        <UButton
          v-if="state && state.phase !== 'FINISHED'"
          icon="i-lucide-settings-2"
          color="neutral"
          variant="ghost"
          size="sm"
          :aria-label="t('vocabLive.settings')"
          data-testid="live-settings"
          @click="settingsOpen = true"
        />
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
          class="max-sm:hidden"
          @click="toggleFullscreen"
        />
        <UDropdownMenu
          v-if="resultsMenu.length"
          :items="resultsMenu"
          :content="{ align: 'end' }"
        >
          <UButton
            icon="i-lucide-ellipsis-vertical"
            color="neutral"
            variant="ghost"
            size="sm"
            :aria-label="t('vocabLive.moreActions')"
            :loading="busyAction === 'play_again' || busyAction === 'practice'"
            data-testid="live-results-menu"
          />
        </UDropdownMenu>
        <UButton
          v-if="inGame"
          :label="t('vocabLive.endGame')"
          icon="i-lucide-flag"
          color="error"
          variant="soft"
          size="sm"
          :loading="busyAction === 'finish'"
          @click="endGame"
        />
      </div>
    </header>

    <!-- Controls while playing -->
    <div
      v-if="state && inGame"
      class="border-b border-default bg-elevated/40 px-4 sm:px-6 py-2 flex flex-wrap items-center gap-2"
      data-testid="live-controls"
    >
      <UButton
        :label="state.paused ? t('vocabLive.resume') : t('vocabLive.pause')"
        :icon="state.paused ? 'i-lucide-play' : 'i-lucide-pause'"
        :color="state.paused ? 'primary' : 'neutral'"
        :variant="state.paused ? 'solid' : 'outline'"
        size="sm"
        :disabled="!canPause && !state.paused"
        data-testid="live-pause"
        @click="sendAction(state.paused ? 'resume' : 'pause')"
      />
      <UButton
        v-if="hasDeadline && (state.phase === 'QUESTION' || state.phase === 'RELAY_RACING')"
        label="+10s"
        icon="i-lucide-timer-reset"
        color="neutral"
        variant="outline"
        size="sm"
        data-testid="live-add-time"
        @click="sendAction('add_time', { seconds: 10 })"
      />
      <USwitch
        v-if="state.config.mode !== 'RELAY'"
        :model-value="state.config.autoAdvance"
        :label="t('vocabLive.autoAdvanceShort')"
        size="sm"
        class="ms-1"
        data-testid="live-auto-toggle"
        @update:model-value="v => setConfig({ autoAdvance: !!v })"
      />
      <span class="text-xs text-muted ms-auto max-sm:hidden">{{ t('vocabLive.keysHint') }}</span>
      <UButton
        v-if="state.phase !== 'RELAY_RACING'"
        :label="nextLabel"
        icon="i-lucide-skip-forward"
        trailing
        color="primary"
        size="sm"
        :loading="busyAction === 'next'"
        data-testid="live-next"
        @click="sendAction('next')"
      />
    </div>

    <!-- Paused -->
    <div
      v-if="state?.paused"
      class="bg-warning/15 text-amber-800 dark:text-amber-200 text-center font-extrabold py-2 flex items-center justify-center gap-2"
      data-testid="live-paused"
    >
      <UIcon
        name="i-lucide-pause"
        class="size-4"
      />{{ t('vocabLive.pausedBanner') }}
    </div>

    <!-- Error / loading -->
    <div
      v-if="loadError"
      class="flex-1 grid place-items-center p-6"
    >
      <UEmpty
        icon="i-lucide-radio-tower"
        :title="t('vocabLive.roomNotFound')"
        :description="loadError"
        :actions="[{ label: t('vocabLive.backToDecks'), to: '/teacher/library?kind=DECK', icon: 'i-lucide-arrow-left' }]"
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

    <!-- LOBBY -->
    <main
      v-else-if="state.phase === 'LOBBY'"
      class="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 flex flex-col gap-6"
    >
      <div class="rounded-2xl border border-default bg-elevated/60 p-5 sm:p-8 grid md:grid-cols-[1fr_auto] gap-6 items-center">
        <div class="flex flex-col gap-4">
          <div class="flex flex-wrap items-center gap-2 text-sm text-muted">
            <UIcon
              name="i-lucide-smartphone"
              class="size-4 text-primary"
            />
            <span>{{ t('vocabLive.joinAt') }}</span>
            <code class="px-2 py-0.5 rounded bg-default border border-default font-bold text-highlighted">{{ shortJoinHost }}</code>
          </div>
          <div class="flex flex-wrap items-baseline gap-4">
            <span class="text-xs font-extrabold uppercase tracking-widest text-muted">{{ t('vocabLive.gamePin') }}</span>
            <span class="font-mono text-5xl sm:text-7xl font-black tracking-widest text-primary select-all">{{ formatLivePin(state.pin) }}</span>
          </div>
          <UAlert
            v-if="state.groupName"
            icon="i-lucide-users"
            color="primary"
            variant="subtle"
            :title="t('vocabLive.classModeOn', { group: state.groupName })"
            :description="t('vocabLive.classModeOnText')"
          />
          <UAlert
            v-if="state.locked"
            icon="i-lucide-lock"
            color="warning"
            variant="subtle"
            :title="t('vocabLive.lockedText')"
          />
          <div class="flex flex-wrap items-center gap-2 pt-1">
            <UButton
              :label="t('vocabLive.copyLink')"
              icon="i-lucide-copy"
              color="neutral"
              variant="outline"
              @click="copyJoinLink"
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
        <div class="flex flex-col items-center gap-2 justify-self-center md:justify-self-end">
          <!-- eslint-disable-next-line vue/no-v-html -- an SVG made here from the join link -->
          <div
            class="bg-white p-3 rounded-2xl shadow-sm border border-default size-40 sm:size-48 [&>svg]:w-full [&>svg]:h-full"
            v-html="qrSvg"
          />
          <span class="text-xs font-semibold text-muted">{{ t('vocabLive.scanToJoin') }}</span>
        </div>
      </div>

      <section class="flex flex-col gap-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-lg font-extrabold text-highlighted flex items-center gap-2">
            <UIcon
              name="i-lucide-users"
              class="size-5 text-primary"
            />
            {{ t('vocabLive.waitingPlayers', { n: state.playerCount }) }}
          </h2>
          <div
            v-if="isTeams"
            class="flex flex-wrap items-center gap-1.5"
          >
            <UButton
              v-if="unassigned.length"
              :label="t('vocabLive.fillTeams', { n: unassigned.length })"
              icon="i-lucide-user-plus"
              size="sm"
              color="primary"
              variant="soft"
              data-testid="live-fill-teams"
              @click="sendAction('fill_teams')"
            />
            <UButton
              :label="t('vocabLive.shuffleTeams')"
              icon="i-lucide-shuffle"
              size="sm"
              color="neutral"
              variant="outline"
              :disabled="state.playerCount < 2"
              :loading="busyAction === 'balance_teams'"
              @click="sendAction('balance_teams')"
            />
            <UButton
              :label="t('vocabLive.addTeam')"
              icon="i-lucide-plus"
              size="sm"
              color="neutral"
              variant="outline"
              :disabled="state.teamList.length >= 10"
              data-testid="live-add-team"
              @click="sendAction('add_team')"
            />
          </div>
        </div>
        <p
          v-if="isTeams"
          class="text-xs text-muted -mt-1"
        >
          {{ state.config.teamSetup === 'CHOOSE' ? t('vocabLive.chooseLobbyHint') : t('vocabLive.teamBuilderHint') }}
        </p>

        <div
          v-if="!state.playerCount && !isTeams"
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

        <!-- Team builder -->
        <template v-else-if="isTeams">
          <div
            v-if="unassigned.length || selected.length"
            class="rounded-2xl border-2 border-dashed border-accented p-3 flex flex-col gap-2"
            data-testid="live-unassigned"
            @dragover.prevent
            @drop="onDrop(null)"
          >
            <div class="flex items-center justify-between gap-2">
              <p class="text-sm font-extrabold text-highlighted">
                {{ t('vocabLive.notInTeam', { n: unassigned.length }) }}
              </p>
              <UButton
                v-if="selected.length"
                :label="t('vocabLive.clearSelection', { n: selected.length })"
                size="xs"
                color="neutral"
                variant="ghost"
                @click="selected = []"
              />
            </div>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="p in unassigned"
                :key="p.id"
                type="button"
                draggable="true"
                class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-sm font-semibold cursor-grab"
                :class="selected.includes(p.id) ? 'bg-primary text-inverted border-primary' : 'bg-elevated border-default text-highlighted'"
                data-testid="live-chip"
                @click="toggleSelect(p.id)"
                @dragstart="onDragStart(p.id)"
              >
                <span
                  class="size-1.5 rounded-full"
                  :class="p.connected ? 'bg-emerald-500' : 'bg-dimmed'"
                />{{ p.name }}
              </button>
            </div>
          </div>
          <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div
              v-for="tm in lobbyTeams"
              :key="tm.id"
              class="rounded-2xl border-2 p-4 bg-default flex flex-col gap-3 transition-shadow"
              :style="{ borderColor: tm.color }"
              :data-testid="`live-team-${tm.id}`"
              @dragover.prevent
              @drop="onDrop(tm.id)"
            >
              <div class="flex items-center justify-between gap-2">
                <UPopover
                  :open="editing?.id === tm.id"
                  @update:open="v => { if (!v) editing = null }"
                >
                  <button
                    type="button"
                    class="flex items-center gap-2 min-w-0 rounded-lg px-1 -mx-1 hover:bg-elevated cursor-pointer"
                    :title="t('vocabLive.renameTeam')"
                    @click="editing = { id: tm.id, name: tm.name, emoji: tm.emoji }"
                  >
                    <span class="text-2xl">{{ tm.emoji }}</span>
                    <span class="font-extrabold text-highlighted text-lg truncate">{{ tm.name }}</span>
                    <UIcon
                      name="i-lucide-pencil"
                      class="size-3.5 text-dimmed shrink-0"
                    />
                  </button>
                  <template #content>
                    <form
                      v-if="editing"
                      class="p-3 flex flex-col gap-2 w-64"
                      @submit.prevent="saveTeam"
                    >
                      <UInput
                        v-model="editing.name"
                        maxlength="24"
                        autofocus
                        :placeholder="t('vocabLive.teamName')"
                        data-testid="live-team-name"
                      />
                      <div class="grid grid-cols-10 gap-0.5">
                        <button
                          v-for="em in EMOJIS"
                          :key="em"
                          type="button"
                          class="text-lg rounded hover:bg-elevated cursor-pointer"
                          :class="editing.emoji === em ? 'bg-primary/15 ring-1 ring-primary' : ''"
                          @click="editing.emoji = em"
                        >
                          {{ em }}
                        </button>
                      </div>
                      <UButton
                        type="submit"
                        :label="t('common.save')"
                        size="sm"
                        block
                      />
                    </form>
                  </template>
                </UPopover>
                <div class="flex items-center gap-1 shrink-0">
                  <UBadge
                    :label="String(tm.players.length)"
                    color="neutral"
                    variant="subtle"
                  />
                  <UButton
                    v-if="state.teamList.length > 2"
                    icon="i-lucide-x"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    :aria-label="t('vocabLive.removeTeam')"
                    @click="sendAction('remove_team', { teamId: tm.id })"
                  />
                </div>
              </div>
              <div class="flex flex-wrap gap-1.5 min-h-8">
                <span
                  v-if="!tm.players.length"
                  class="text-xs text-dimmed italic"
                >{{ t('vocabLive.dropHere') }}</span>
                <span
                  v-for="p in tm.players"
                  :key="p.id"
                  draggable="true"
                  class="inline-flex items-center gap-1.5 ps-2.5 pe-1.5 py-1 rounded-full border text-sm font-semibold cursor-grab"
                  :class="selected.includes(p.id) ? 'bg-primary text-inverted border-primary' : 'bg-elevated border-default text-highlighted'"
                  data-testid="live-chip"
                  @click="toggleSelect(p.id)"
                  @dragstart="onDragStart(p.id)"
                >
                  <GameAvatar
                    :id="p.avatar"
                    :name="p.name"
                    size="xs"
                    :class="p.connected ? '' : 'opacity-50 grayscale'"
                  />
                  {{ p.name }}
                  <button
                    type="button"
                    class="opacity-60 hover:opacity-100 hover:text-error cursor-pointer"
                    :title="t('vocabLive.kick')"
                    @click.stop="kick(p)"
                  >
                    <UIcon
                      name="i-lucide-x"
                      class="size-3.5"
                    />
                  </button>
                </span>
              </div>
              <UButton
                v-if="selected.length && !selected.every(id => tm.players.some(p => p.id === id))"
                :label="t('vocabLive.moveHere', { n: selected.length })"
                icon="i-lucide-arrow-down-to-line"
                size="xs"
                variant="soft"
                class="self-start"
                :data-testid="`live-move-${tm.id}`"
                @click="moveTo(tm.id)"
              />
            </div>
          </div>
        </template>

        <!-- Players (Classic) -->
        <div
          v-else
          class="flex flex-wrap gap-2.5"
        >
          <div
            v-for="p in state.players"
            :key="p.id"
            class="inline-flex items-center gap-2 ps-1.5 pe-4 py-1.5 rounded-full bg-elevated border border-default text-base font-bold text-highlighted shadow-xs animate-[game-pop_400ms_ease-out_both]"
            data-testid="live-lobby-player"
          >
            <GameAvatar
              :id="p.avatar"
              :name="p.name"
              size="sm"
              :class="p.connected ? '' : 'opacity-50 grayscale'"
            />
            <span>{{ p.name }}</span>
            <button
              type="button"
              class="text-muted hover:text-error cursor-pointer"
              :title="t('vocabLive.kick')"
              @click="kick(p)"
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

    <!-- COUNTDOWN -->
    <main
      v-else-if="state.phase === 'COUNTDOWN'"
      class="flex-1 grid place-items-center p-6"
      data-testid="live-countdown"
    >
      <div class="flex flex-col items-center gap-4 text-center">
        <UBadge
          :label="t('vocabLive.questionOf', { n: state.questionIndex + 1, total: state.totalQuestions })"
          color="primary"
          size="lg"
        />
        <span
          v-if="state.double"
          class="text-2xl font-black text-amber-500"
        >{{ t('vocabLive.doublePoints') }}</span>
        <span class="text-[9rem] leading-none font-black text-primary tabular-nums">{{ remainingSec || 1 }}</span>
        <p class="text-lg font-bold text-muted">
          {{ t('vocabLive.getReady') }}
        </p>
      </div>
    </main>

    <!-- GRAMMAR QUESTION & REVEAL -->
    <main
      v-else-if="(state.phase === 'QUESTION' || state.phase === 'REVEAL') && state.grammar"
      class="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 flex flex-col gap-5"
      data-testid="live-grammar"
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-3 min-w-0">
          <UBadge
            :label="`${state.questionIndex + 1} / ${state.totalQuestions}`"
            color="primary"
            variant="solid"
            size="lg"
          />
          <UBadge
            v-if="state.double"
            :label="t('vocabLive.doublePoints')"
            color="warning"
            variant="solid"
            size="lg"
          />
          <span class="text-sm font-bold text-toned truncate">{{ state.grammar.gameTitle }}</span>
          <span class="text-sm font-bold text-muted">{{ t('vocabLive.answeredCount', { answered: state.answeredCount, total: state.connectedCount || state.playerCount }) }}</span>
        </div>
        <div
          v-if="state.phase === 'QUESTION'"
          class="flex items-center gap-2 px-3.5 py-1.5 rounded-full font-mono text-xl font-black"
          :class="remainingSec <= 4 ? 'bg-rose-500/15 text-rose-500 animate-pulse' : 'bg-primary/10 text-primary'"
          data-testid="live-timer"
        >
          <UIcon
            :name="state.paused ? 'i-lucide-pause' : 'i-lucide-timer'"
            class="size-5"
          />
          <span>{{ remainingSec }}s</span>
        </div>
        <div
          v-else-if="hasDeadline"
          class="text-sm font-bold text-muted flex items-center gap-1.5"
        >
          <UIcon
            name="i-lucide-fast-forward"
            class="size-4"
          />{{ t('vocabLive.nextIn', { n: remainingSec }) }}
        </div>
      </div>

      <div
        v-if="state.phase === 'QUESTION' || hasDeadline"
        class="h-2.5 w-full rounded-full bg-elevated overflow-hidden"
      >
        <div
          class="h-full rounded-full transition-all duration-150"
          :class="state.phase === 'QUESTION' ? (remainingSec <= 4 ? 'bg-rose-500' : 'bg-primary') : 'bg-dimmed'"
          :style="{ width: `${timerPct}%` }"
        />
      </div>

      <!-- A tap question: the prompt big, then the tiles -->
      <template v-if="state.grammar.choices">
        <div class="rounded-3xl border border-default bg-elevated/60 px-6 py-8 sm:py-10 text-center flex flex-col items-center justify-center gap-3 min-h-40">
          <p
            v-if="state.grammar.question.prompt"
            class="text-3xl sm:text-4xl font-black text-highlighted leading-tight max-w-4xl text-pretty"
          >
            {{ state.grammar.question.prompt }}
          </p>
          <p
            v-if="state.grammar.question.context"
            class="text-lg sm:text-xl text-toned font-semibold max-w-3xl"
          >
            {{ state.grammar.question.context }}
          </p>
          <img
            v-if="state.grammar.question.imageRef"
            :src="mediaUrl(state.grammar.question.imageRef)"
            alt=""
            class="max-h-56 rounded-2xl object-contain"
          >
        </div>
        <div
          class="grid gap-3 sm:gap-4"
          :class="state.grammar.choices.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'"
        >
          <div
            v-for="(c, idx) in state.grammar.choices"
            :key="c.value"
            class="rounded-2xl p-4 sm:p-5 transition-all flex flex-col gap-3 shadow-sm"
            :class="[
              KAHOOT_TILES[idx % 4]!.bg,
              state.phase === 'REVEAL' && state.grammar.correctValues && !state.grammar.correctValues.includes(c.value) ? 'opacity-40 scale-[0.98]' : '',
              state.phase === 'REVEAL' && state.grammar.correctValues?.includes(c.value) ? 'ring-4 ring-white shadow-lg scale-[1.01]' : ''
            ]"
          >
            <div class="flex items-center gap-3">
              <span class="grid place-items-center size-10 rounded-xl bg-black/20 shrink-0"><GameTileShape
                :index="idx"
                class="size-5"
              /></span>
              <img
                v-if="c.imageRef"
                :src="mediaUrl(c.imageRef)"
                alt=""
                class="size-16 rounded-lg object-cover bg-white/20"
              >
              <span class="text-xl sm:text-2xl font-extrabold leading-snug flex-1">{{ state.grammar.type === 'TRUE_FALSE' ? tfLabel(c.value) : c.text }}</span>
              <UIcon
                v-if="state.phase === 'REVEAL' && state.grammar.correctValues?.includes(c.value)"
                name="i-lucide-check-circle-2"
                class="size-8 shrink-0"
              />
            </div>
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
              <span class="font-mono shrink-0">{{ state.distribution[idx] ?? 0 }} ({{ distPct(idx) }}%)</span>
            </div>
          </div>
        </div>
      </template>

      <!-- Any other exercise: shown as the phones see it; the answer and how the room did after -->
      <div
        v-else
        class="grid gap-5"
        :class="state.phase === 'REVEAL' ? 'lg:grid-cols-[minmax(0,1fr)_22rem]' : ''"
      >
        <div class="min-w-0 text-lg">
          <LmsQuestionPlayer
            :key="state.grammar.question.id"
            :question="state.grammar.question"
            :index="state.questionIndex"
            :model-value="null"
            hide-points
            hide-feedback
            disabled
          />
        </div>
        <aside
          v-if="state.phase === 'REVEAL'"
          class="flex flex-col gap-4 animate-[game-rise_450ms_ease-out_both]"
          data-testid="live-grammar-answer"
        >
          <div class="rounded-2xl bg-success/10 ring-1 ring-success/30 p-4 flex flex-col gap-2">
            <p class="text-xs font-black uppercase tracking-wide text-success flex items-center gap-1.5">
              <UIcon
                name="i-lucide-check-circle-2"
                class="size-4"
              />{{ t('vocabLive.rightAnswer') }}
            </p>
            <ul class="flex flex-col gap-1">
              <li
                v-for="(line, li) in state.grammar.answerLines ?? []"
                :key="li"
                class="font-extrabold text-highlighted text-lg leading-snug"
              >
                {{ line }}
              </li>
            </ul>
          </div>
          <div
            v-if="state.grammar.tally"
            class="rounded-2xl border border-default bg-default p-4 flex flex-col gap-3"
          >
            <div class="flex h-3 rounded-full overflow-hidden bg-elevated">
              <div
                v-for="seg in tallySegments"
                :key="seg.key"
                :class="seg.bar"
                class="h-full transition-all duration-700"
                :style="{ width: `${seg.pct}%` }"
              />
            </div>
            <ul class="grid grid-cols-2 gap-2 text-sm">
              <li
                v-for="seg in tallySegments"
                :key="seg.key"
                class="flex items-center gap-2"
              >
                <span
                  class="size-2.5 rounded-full"
                  :class="seg.bar"
                />
                <span class="text-muted">{{ seg.label }}</span>
                <span class="ms-auto font-mono font-black text-highlighted">{{ seg.count }}</span>
              </li>
            </ul>
          </div>
        </aside>
      </div>

      <!-- Who has answered (while the question runs) -->
      <div
        v-if="state.phase === 'QUESTION' && state.playerCount <= 60"
        class="flex flex-wrap gap-1.5"
      >
        <span
          v-for="p in state.players"
          :key="p.id"
          class="inline-flex items-center gap-1 ps-0.5 pe-2 py-0.5 rounded-full text-xs font-semibold border"
          :class="p.answered ? 'bg-primary/10 border-primary/30 text-primary' : 'border-default text-dimmed'"
        ><GameAvatar
          :id="p.avatar"
          :name="p.name"
          size="xs"
        />{{ p.name }}</span>
      </div>
    </main>

    <!-- QUESTION & REVEAL -->
    <main
      v-else-if="(state.phase === 'QUESTION' || state.phase === 'REVEAL') && state.question"
      class="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 flex flex-col gap-5"
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-3">
          <UBadge
            :label="`${state.questionIndex + 1} / ${state.totalQuestions}`"
            color="primary"
            variant="solid"
            size="lg"
          />
          <UBadge
            v-if="state.double"
            :label="t('vocabLive.doublePoints')"
            color="warning"
            variant="solid"
            size="lg"
          />
          <span class="text-sm font-bold text-muted">{{ t('vocabLive.answeredCount', { answered: state.answeredCount, total: state.connectedCount || state.playerCount }) }}</span>
        </div>
        <div
          v-if="state.phase === 'QUESTION'"
          class="flex items-center gap-2 px-3.5 py-1.5 rounded-full font-mono text-xl font-black"
          :class="remainingSec <= 4 ? 'bg-rose-500/15 text-rose-500 animate-pulse' : 'bg-primary/10 text-primary'"
          data-testid="live-timer"
        >
          <UIcon
            :name="state.paused ? 'i-lucide-pause' : 'i-lucide-timer'"
            class="size-5"
          />
          <span>{{ remainingSec }}s</span>
        </div>
        <div
          v-else-if="hasDeadline"
          class="text-sm font-bold text-muted flex items-center gap-1.5"
        >
          <UIcon
            name="i-lucide-fast-forward"
            class="size-4"
          />{{ t('vocabLive.nextIn', { n: remainingSec }) }}
        </div>
      </div>

      <div
        v-if="state.phase === 'QUESTION' || hasDeadline"
        class="h-2.5 w-full rounded-full bg-elevated overflow-hidden"
      >
        <div
          class="h-full rounded-full transition-all duration-150"
          :class="state.phase === 'QUESTION' ? (remainingSec <= 4 ? 'bg-rose-500' : 'bg-primary') : 'bg-dimmed'"
          :style="{ width: `${timerPct}%` }"
        />
      </div>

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
            <span class="grid place-items-center size-10 rounded-xl bg-black/20 shrink-0"><GameTileShape
              :index="idx"
              class="size-5"
            /></span>
            <span class="text-xl sm:text-2xl font-extrabold leading-snug flex-1">{{ opt }}</span>
            <UIcon
              v-if="state.phase === 'REVEAL' && state.question.correctIndex === idx"
              name="i-lucide-check-circle-2"
              class="size-8 shrink-0"
            />
          </div>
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
            <span class="font-mono shrink-0">{{ state.distribution[idx] ?? 0 }} ({{ distPct(idx) }}%)</span>
          </div>
        </div>
      </div>

      <!-- Who has answered (while the question runs) -->
      <div
        v-if="state.phase === 'QUESTION' && state.playerCount <= 60"
        class="flex flex-wrap gap-1.5"
      >
        <span
          v-for="p in state.players"
          :key="p.id"
          class="inline-flex items-center gap-1 ps-0.5 pe-2 py-0.5 rounded-full text-xs font-semibold border"
          :class="p.answered ? 'bg-primary/10 border-primary/30 text-primary' : 'border-default text-dimmed'"
        ><GameAvatar
          :id="p.avatar"
          :name="p.name"
          size="xs"
        />{{ p.name }}</span>
      </div>
    </main>

    <!-- LEADERBOARD -->
    <main
      v-else-if="state.phase === 'LEADERBOARD'"
      class="flex-1 max-w-3xl w-full mx-auto p-4 sm:p-6 flex flex-col gap-5"
      data-testid="live-leaderboard"
    >
      <div class="flex items-center justify-between gap-3">
        <h2 class="text-2xl sm:text-3xl font-black text-highlighted">
          {{ state.config.mode === 'TEAM_BATTLE' ? t('vocabLive.teamStandings') : t('vocabLive.leaderboard') }}
        </h2>
        <span
          v-if="hasDeadline"
          class="text-sm font-bold text-muted"
        >{{ t('vocabLive.nextIn', { n: remainingSec }) }}</span>
      </div>
      <TransitionGroup
        tag="ol"
        name="standings"
        class="relative flex flex-col gap-2.5"
        data-testid="live-standings"
      >
        <li
          v-for="(r, i) in standingsShown"
          :key="r.row.id"
          class="rounded-2xl px-4 sm:px-5 py-3.5 sm:py-4 flex items-center gap-3 shadow-sm animate-[game-slide_500ms_cubic-bezier(0.34,1.3,0.5,1)_both]"
          :class="[
            i === 0 ? 'bg-primary text-inverted' : 'bg-default ring-1 ring-default',
            standingsStage === 'after' && r.row.rankDelta > 0 ? 'animate-[game-glow_1.4s_ease-out_900ms_both]' : ''
          ]"
          :style="{ animationDelay: standingsStage === 'before' ? `${i * 90}ms` : undefined }"
        >
          <span
            class="grid place-items-center size-9 rounded-full font-black text-lg shrink-0"
            :class="i === 0 ? 'bg-white/20' : 'bg-elevated text-muted'"
          >{{ standingsStage === 'before' ? i + 1 : r.row.rank }}</span>
          <span
            v-if="r.row.emoji"
            class="grid place-items-center size-11 rounded-xl text-2xl shrink-0"
            :style="{ backgroundColor: r.row.color ?? undefined }"
          >{{ r.row.emoji }}</span>
          <GameAvatar
            v-else
            :id="r.row.avatar"
            :name="r.row.name"
            size="md"
          />
          <span
            class="font-black text-xl flex-1 truncate"
            :class="i === 0 ? '' : 'text-highlighted'"
          >{{ r.row.name }}</span>
          <span
            v-if="standingsStage === 'after' && r.row.rankDelta > 0"
            class="text-sm font-black flex items-center animate-[game-pop_500ms_ease-out_700ms_both]"
            :class="i === 0 ? '' : 'text-success'"
          ><UIcon
            name="i-lucide-arrow-up"
            class="size-4"
          />{{ r.row.rankDelta }}</span>
          <span
            v-if="r.row.streak >= 2"
            class="text-sm font-black"
            :class="i === 0 ? '' : 'text-amber-500'"
          >🔥{{ r.row.streak }}</span>
          <GameCountUp
            :value="r.score"
            :from="r.from"
            :duration="SHUFFLE_COUNT_MS"
            class="font-mono text-2xl font-black min-w-[4ch] text-end"
            :class="i === 0 ? '' : 'text-primary'"
          />
        </li>
      </TransitionGroup>
    </main>

    <!-- RELAY -->
    <main
      v-else-if="state.phase === 'RELAY_RACING'"
      class="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 flex flex-col gap-5"
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-2xl sm:text-3xl font-black text-highlighted">
            🏁 {{ state.config.relayGoal === 'TIME' ? t('vocabLive.relayRaceTime', { n: state.config.relayMinutes }) : t('vocabLive.relayRaceTitle', { target: state.config.relayTarget }) }}
          </h2>
          <p class="text-sm text-muted">
            {{ t('vocabLive.relayRaceSubtitle') }}
          </p>
        </div>
        <div
          v-if="hasDeadline"
          class="flex items-center gap-2 px-4 py-2 rounded-full font-mono text-2xl font-black bg-primary/10 text-primary"
          data-testid="live-race-clock"
        >
          <UIcon
            name="i-lucide-timer"
            class="size-6"
          />{{ clock(remainingMs) }}
        </div>
        <UBadge
          v-else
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
                :class="tm.lastEvent.type === 'correct' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'"
              >
                <template v-if="tm.lastEvent.type === 'correct'">✓ {{ tm.lastEvent.byName }}</template>
                <template v-else>✗ {{ tm.lastEvent.byName }} → {{ tm.lastEvent.correctText }}</template>
              </span>
              <span
                v-if="(tm.streak ?? 0) >= 2"
                class="text-sm font-black text-amber-500"
              >🔥 {{ tm.streak }}</span>
              <span class="font-mono text-2xl font-black text-highlighted">
                {{ tm.score }}<span
                  v-if="tm.target"
                  class="text-sm text-muted"
                > / {{ tm.target }}</span>
              </span>
            </div>
          </div>
          <div class="relative h-5 rounded-full bg-elevated overflow-hidden">
            <div
              class="h-full rounded-full transition-all duration-500 ease-out flex items-center justify-end pr-2"
              :style="{
                width: `${Math.max(4, Math.min(100, (tm.score / Math.max(1, tm.target ?? Math.max(10, ...state.teams.map(x => x.score)))) * 100))}%`,
                backgroundColor: tm.color
              }"
            >
              <span class="text-xs leading-none">{{ tm.emoji }}</span>
            </div>
          </div>
        </div>
      </div>
    </main>

    <!-- FINISHED -->
    <main
      v-else-if="state.phase === 'FINISHED'"
      class="flex-1 max-w-5xl w-full mx-auto p-4 sm:p-6 flex flex-col gap-8"
    >
      <div class="text-center flex flex-col items-center gap-2">
        <span class="text-5xl">🏆</span>
        <h2 class="text-3xl sm:text-4xl font-black text-highlighted">
          {{ t('vocabLive.podiumTitle') }}
        </h2>
        <p
          v-if="state.groupName"
          class="text-sm text-muted"
        >
          {{ t('vocabLive.savedToClass', { group: state.groupName }) }}
        </p>
      </div>

      <div
        v-if="podiumOrder.length"
        class="grid grid-cols-3 gap-3 sm:gap-5 items-end max-w-3xl w-full mx-auto pt-4"
      >
        <div
          v-for="entry in podiumOrder"
          :key="entry.rank"
          class="flex flex-col items-center text-center gap-2"
          data-testid="live-podium-place"
        >
          <div
            class="podium-name flex flex-col items-center gap-1 max-w-full"
            :data-up="podiumUp(entry.rank)"
          >
            <GameAvatar
              v-if="entry.avatar"
              :id="entry.avatar"
              :name="entry.title"
              :size="entry.rank === 1 ? 'xl' : 'lg'"
            />
            <p class="font-black text-base sm:text-xl text-highlighted truncate max-w-full">
              {{ entry.title }}
            </p>
            <p class="text-xs text-muted truncate max-w-full">
              {{ entry.subtitle }}
            </p>
          </div>
          <div
            class="podium-bar w-full rounded-t-2xl flex flex-col items-center justify-center text-white font-black shadow-md px-2"
            :data-up="podiumUp(entry.rank)"
            :class="entry.rank === 1 ? 'h-40 sm:h-52 bg-amber-500' : entry.rank === 2 ? 'h-30 sm:h-38 bg-slate-400' : 'h-24 sm:h-28 bg-amber-700'"
          >
            <span class="text-3xl sm:text-4xl">{{ entry.rank === 1 ? '🥇' : entry.rank === 2 ? '🥈' : '🥉' }}</span>
            <span
              v-if="podiumUp(entry.rank)"
              class="font-mono text-sm sm:text-lg mt-1"
            ><GameCountUp
              :value="entry.score"
              :from="0"
              :duration="900"
              @start="playCountTicks($event, muted)"
            />{{ entry.suffix }}</span>
          </div>
        </div>
      </div>

      <section
        v-if="state.hardestWords.length"
        class="flex flex-col gap-3"
      >
        <h3
          class="text-lg font-extrabold text-highlighted flex items-center gap-2 animate-[game-rise_450ms_ease-out_both]"
          :style="{ animationDelay: `${finaleDelay}ms` }"
        >
          <UIcon
            name="i-lucide-flame"
            class="size-5 text-rose-500"
          />
          {{ isGrammar ? t('vocabLive.hardestQuestions') : t('vocabLive.hardestWords') }}
        </h3>
        <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div
            v-for="(w, wi) in state.hardestWords"
            :key="w.cardId"
            class="rounded-xl border border-default bg-elevated/40 p-3.5 flex flex-col gap-2 animate-[game-rise_500ms_ease-out_both]"
            :style="{ animationDelay: `${finaleDelay + wi * 90}ms` }"
          >
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <p
                  class="font-extrabold text-highlighted"
                  :class="isGrammar ? 'line-clamp-2' : 'truncate'"
                >
                  {{ w.term }}
                </p>
                <p class="text-sm text-muted truncate">
                  {{ w.translation }}
                </p>
              </div>
              <UButton
                v-if="!isGrammar"
                icon="i-lucide-volume-2"
                color="neutral"
                variant="ghost"
                size="xs"
                :aria-label="t('vocabLive.pronounce')"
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

      <section class="flex flex-col gap-3">
        <h3
          class="text-lg font-extrabold text-highlighted animate-[game-rise_450ms_ease-out_both]"
          :style="{ animationDelay: `${finaleDelay + 150}ms` }"
        >
          {{ t('vocabLive.fullStandings') }}
        </h3>
        <div class="divide-y divide-default rounded-2xl border border-default overflow-hidden bg-default">
          <div
            v-for="(p, pi) in state.players"
            :key="p.id"
            class="px-4 py-3 flex items-center justify-between gap-3 animate-[game-rise_450ms_ease-out_both]"
            :style="{ animationDelay: `${finaleDelay + 200 + Math.min(pi, 12) * 70}ms` }"
          >
            <div class="flex items-center gap-3 min-w-0">
              <span class="font-mono font-black text-muted w-7">#{{ p.rank }}</span>
              <span
                v-if="p.team"
                class="text-lg"
                :title="p.team.name"
              >{{ p.team.emoji }}</span>
              <GameAvatar
                :id="p.avatar"
                :name="p.name"
                size="sm"
              />
              <span class="font-bold text-highlighted truncate">{{ p.name }}</span>
            </div>
            <div class="flex items-center gap-4 text-sm shrink-0">
              <span class="text-muted hidden sm:inline">✓ {{ p.correct }} / ✗ {{ p.wrong }} · {{ p.accuracy }}%</span>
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

    <!-- Settings (the lobby: everything; while playing: pacing and the door) -->
    <USlideover
      v-model:open="settingsOpen"
      :title="t('vocabLive.settings')"
      :description="state?.phase === 'LOBBY' ? t('vocabLive.settingsLobby') : t('vocabLive.settingsInGame')"
    >
      <template #body>
        <div
          v-if="state"
          class="flex flex-col gap-4"
          data-testid="live-settings-panel"
        >
          <template v-if="state.config.mode !== 'RELAY'">
            <UFormField
              :label="t('vocabLive.timePerQuestion')"
              :help="state.phase !== 'LOBBY' ? t('vocabLive.fromNextQuestion') : undefined"
            >
              <UInputNumber
                :model-value="state.config.timePerQuestion"
                :min="LIVE_LIMITS.timePerQuestion[0]"
                :max="LIVE_LIMITS.timePerQuestion[1]"
                :step="5"
                class="w-full"
                @update:model-value="v => v && setConfig({ timePerQuestion: v })"
              />
            </UFormField>
            <template v-if="state.phase === 'LOBBY' && state.grammarTypeCounts">
              <VocabLiveTypePicker
                v-model="chosenTypes"
                :counts="state.grammarTypeCounts"
                compact
              />
              <p
                v-if="pendingNoTypes"
                class="text-xs text-warning -mt-2"
                role="status"
              >
                {{ t('vocabLive.pickTypesAlert') }}
              </p>
            </template>
            <UFormField
              v-if="state.phase === 'LOBBY'"
              :label="t('vocabLive.questionCount')"
            >
              <UInputNumber
                :model-value="Math.min(state.config.questionCount, lobbyMaxQuestions)"
                :min="Math.min(LIVE_LIMITS.questionCount[0], lobbyMaxQuestions)"
                :max="lobbyMaxQuestions"
                class="w-full"
                @update:model-value="v => v && setConfig({ questionCount: v })"
              />
            </UFormField>
            <USwitch
              :model-value="state.config.autoAdvance"
              :label="t('vocabLive.autoAdvance')"
              :description="t('vocabLive.autoAdvanceHelp')"
              @update:model-value="v => setConfig({ autoAdvance: !!v })"
            />
            <UFormField :label="t('vocabLive.revealSeconds')">
              <UInputNumber
                :model-value="state.config.revealSeconds"
                :min="LIVE_LIMITS.revealSeconds[0]"
                :max="LIVE_LIMITS.revealSeconds[1]"
                class="w-full"
                @update:model-value="v => v && setConfig({ revealSeconds: v })"
              />
            </UFormField>
            <UFormField :label="t('vocabLive.countdown')">
              <USelect
                :model-value="state.config.countdownSeconds"
                :items="countdownItems"
                class="w-full"
                @update:model-value="v => setConfig({ countdownSeconds: Number(v) })"
              />
            </UFormField>
            <USwitch
              :model-value="state.config.showLeaderboard"
              :label="t('vocabLive.showLeaderboard')"
              @update:model-value="v => setConfig({ showLeaderboard: !!v })"
            />
            <UFormField
              :label="t('vocabLive.gameMinutes')"
              :help="t('vocabLive.gameMinutesHelp')"
            >
              <UInputNumber
                :model-value="state.config.gameMinutes"
                :min="0"
                :max="LIVE_LIMITS.gameMinutes[1]"
                class="w-full"
                @update:model-value="v => setConfig({ gameMinutes: Number(v ?? 0) })"
              />
            </UFormField>
          </template>
          <template v-if="state.phase === 'LOBBY' && state.config.mode !== 'CLASSIC'">
            <UFormField :label="t('vocabLive.teamSetup')">
              <USelect
                :model-value="state.config.teamSetup"
                :items="[
                  { label: t('vocabLive.teamsBySize'), value: 'BY_SIZE' },
                  { label: t('vocabLive.teamsByCount'), value: 'BY_COUNT' },
                  { label: t('vocabLive.teamsManual'), value: 'MANUAL' },
                  { label: t('vocabLive.teamsChoose'), value: 'CHOOSE' }
                ]"
                class="w-full"
                @update:model-value="v => setConfig({ teamSetup: v as VocabLiveConfig['teamSetup'] })"
              />
            </UFormField>
            <UFormField
              v-if="state.config.teamSetup === 'BY_SIZE'"
              :label="t('vocabLive.teamSize')"
            >
              <UInputNumber
                :model-value="state.config.teamSize"
                :min="LIVE_LIMITS.teamSize[0]"
                :max="LIVE_LIMITS.teamSize[1]"
                class="w-full"
                @update:model-value="v => v && setConfig({ teamSize: v })"
              />
            </UFormField>
            <UFormField
              v-else
              :label="t('vocabLive.teamCount')"
            >
              <UInputNumber
                :model-value="state.config.teamCount"
                :min="LIVE_LIMITS.teamCount[0]"
                :max="LIVE_LIMITS.teamCount[1]"
                class="w-full"
                @update:model-value="v => v && setConfig({ teamCount: v })"
              />
            </UFormField>
          </template>
          <USeparator />
          <UFormField :label="t('vocabLive.maxPlayers')">
            <UInputNumber
              :model-value="state.config.maxPlayers"
              :min="LIVE_LIMITS.maxPlayers[0]"
              :max="LIVE_LIMITS.maxPlayers[1]"
              class="w-full"
              @update:model-value="v => v && setConfig({ maxPlayers: v })"
            />
          </UFormField>
          <USwitch
            :model-value="state.config.allowLateJoin"
            :label="t('vocabLive.allowLateJoin')"
            :description="t('vocabLive.allowLateJoinHelp')"
            @update:model-value="v => setConfig({ allowLateJoin: !!v })"
          />
          <USwitch
            :model-value="state.locked"
            :label="t('vocabLive.lock')"
            :description="t('vocabLive.lockHelp')"
            @update:model-value="v => sendAction(v ? 'lock' : 'unlock')"
          />
        </div>
      </template>
    </USlideover>
  </div>
</template>
