<script setup lang="ts">
import { DEFAULT_VOCAB_LIVE_CONFIG, LIVE_LIMITS, normalizeLiveConfig, type VocabLiveConfig, type VocabLiveMode } from '#shared/utils/vocab-live'
import { GRAMMAR_QUESTION_TYPES } from '#shared/utils/grammar'
import { LMS_QUESTION_META, type LmsQuestionType } from '#shared/utils/lms'

/**
 * Opens a live game for a deck, or a grammar topic (`grammarTopicId`; then `cardCount` is its
 * question count, `typeCounts` its questions by exercise type, the host picks the types to play (all
 * by default), every question of them is asked by default, and there is no Relay): the mode, the questions, the pacing (going on by itself, the
 * countdown, the leaderboard, a time limit), the teams, the scoring, and who may join (anyone with
 * the PIN, or one group's students in class mode). The last settings are remembered.
 */
const props = defineProps<{
  deckId?: string | null
  grammarTopicId?: string | null
  deckTitle: string
  cardCount: number
  /** A grammar topic's questions by exercise type. */
  typeCounts?: Partial<Record<LmsQuestionType, number>>
}>()
const isGrammar = computed(() => !!props.grammarTopicId)

const open = defineModel<boolean>('open', { default: false })
const { t, locale } = useI18n()
const toast = useToast()
const STORE = 'vocab-live-settings'

const uiLocale = () => (locale.value === 'ru' ? 'ru' : locale.value === 'en' ? 'en' : 'uz') as VocabLiveConfig['locale']
const form = reactive<VocabLiveConfig>({ ...DEFAULT_VOCAB_LIVE_CONFIG, locale: uiLocale() })

interface HistoryRow {
  id: string
  pin: string
  mode: VocabLiveMode
  status: string
  playerCount: number
  createdAt: string
  summary?: {
    podium?: Array<{ name: string, score: number }>
    teams?: Array<{ name: string, emoji: string, score: number }>
  } | null
}

// ---- a grammar game: which exercise types it asks ----
/** The topic's exercise types, in the editor's order, with how many questions each has. */
const typeOptions = computed(() => GRAMMAR_QUESTION_TYPES
  .map(type => ({ type, count: props.typeCounts?.[type] ?? 0 }))
  .filter(o => o.count > 0))
const chosenTypes = ref<LmsQuestionType[]>([])
const chosenCount = computed(() => typeOptions.value.filter(o => chosenTypes.value.includes(o.type)).reduce((n, o) => n + o.count, 0))
const allTypesChosen = computed(() => typeOptions.value.every(o => chosenTypes.value.includes(o.type)))
function toggleType(type: LmsQuestionType) {
  chosenTypes.value = chosenTypes.value.includes(type) ? chosenTypes.value.filter(x => x !== type) : [...chosenTypes.value, type]
}
function chooseAllTypes() {
  chosenTypes.value = allTypesChosen.value ? [] : typeOptions.value.map(o => o.type)
}
// Every question of the chosen types, unless the host asks for fewer.
watch(chosenCount, (n) => {
  if (isGrammar.value) form.questionCount = Math.max(1, n)
})

const history = ref<HistoryRow[]>([])
const launching = ref(false)
const { data: classesData, execute: loadClasses } = useLazyFetch<{ classes: Array<{ id: string, name: string, archived: boolean }> }>('/api/classes', { default: () => ({ classes: [] }), immediate: false })

watch(open, async (isOpen) => {
  if (!isOpen) return
  // The last settings this teacher used, made to fit this deck.
  let saved: Partial<VocabLiveConfig> = {}
  try { saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') } catch {}
  Object.assign(form, normalizeLiveConfig({ ...DEFAULT_VOCAB_LIVE_CONFIG, locale: uiLocale(), ...saved, groupId: null }, props.cardCount))
  form.questionCount = Math.min(form.questionCount, Math.max(4, props.cardCount))
  if (isGrammar.value) {
    chosenTypes.value = typeOptions.value.map(o => o.type)
    form.questionCount = chosenCount.value || props.cardCount
    if (form.mode === 'RELAY') form.mode = 'CLASSIC'
  }
  void loadClasses()
  if (!props.deckId && !props.grammarTopicId) return
  try {
    const query = isGrammar.value ? { grammarTopicId: props.grammarTopicId } : { deckId: props.deckId }
    const res = await $fetch<{ games: HistoryRow[] }>('/api/vocab/live/history', { query })
    history.value = res.games.filter(g => g.status === 'FINISHED').slice(0, 5)
  } catch {
    history.value = []
  }
})

const modeCards = computed(() => [
  { value: 'CLASSIC' as const, icon: 'i-lucide-zap', title: t('vocabLive.modeClassic'), desc: t('vocabLive.modeClassicDesc'), accent: 'text-amber-500 bg-amber-500/10' },
  { value: 'TEAM_BATTLE' as const, icon: 'i-lucide-shield', title: t('vocabLive.modeTeamBattle'), desc: t('vocabLive.modeTeamBattleDesc'), accent: 'text-blue-500 bg-blue-500/10' },
  ...(isGrammar.value ? [] : [{ value: 'RELAY' as const, icon: 'i-lucide-users', title: t('vocabLive.modeRelay'), desc: t('vocabLive.modeRelayDesc'), accent: 'text-emerald-500 bg-emerald-500/10' }])
])
const promptItems = computed(() => [
  { label: t('vocabLive.promptEnToLocal'), value: 'EN_TO_LOCAL' },
  { label: t('vocabLive.promptLocalToEn'), value: 'LOCAL_TO_EN' },
  { label: t('vocabLive.promptDefToWord'), value: 'DEF_TO_WORD' },
  { label: t('vocabLive.promptAudioToWord'), value: 'AUDIO_TO_WORD' },
  { label: t('vocabLive.promptMixed'), value: 'MIXED' }
])
const langItems = [
  { label: 'O‘zbekcha', value: 'uz' },
  { label: 'Русский', value: 'ru' },
  { label: 'English', value: 'en' }
]
const countdownItems = computed(() => [0, 3, 5].map(s => ({ label: s ? t('vocabLive.secondsN', { n: s }) : t('vocabLive.off'), value: s })))
const teamSetupItems = computed(() => [
  { value: 'BY_SIZE', label: t('vocabLive.teamsBySize'), description: t('vocabLive.teamsBySizeHelp') },
  { value: 'BY_COUNT', label: t('vocabLive.teamsByCount'), description: t('vocabLive.teamsByCountHelp') },
  { value: 'MANUAL', label: t('vocabLive.teamsManual'), description: t('vocabLive.teamsManualHelp') },
  { value: 'CHOOSE', label: t('vocabLive.teamsChoose'), description: t('vocabLive.teamsChooseHelp') }
])
const scoringItems = computed(() => [
  { value: 'STANDARD', label: t('vocabLive.scoringStandard'), description: t('vocabLive.scoringStandardHelp') },
  { value: 'DOUBLE_FINAL', label: t('vocabLive.scoringDouble'), description: t('vocabLive.scoringDoubleHelp') },
  { value: 'ACCURACY', label: t('vocabLive.scoringAccuracy'), description: t('vocabLive.scoringAccuracyHelp') }
])
const relayGoalItems = computed(() => [
  { value: 'TARGET', label: t('vocabLive.relayGoalTarget') },
  { value: 'TIME', label: t('vocabLive.relayGoalTime') }
])
const groupItems = computed(() => [
  { label: t('vocabLive.anyoneWithPin'), value: null },
  ...classesData.value.classes.filter(c => !c.archived).map(c => ({ label: c.name, value: c.id }))
])
const timeChips = [10, 20, 30, 60]

/** A grammar game without type counts (an older caller) asks from every question. */
const grammarSize = computed(() => (typeOptions.value.length ? chosenCount.value : props.cardCount))
const maxQuestions = computed(() => (isGrammar.value ? Math.max(1, grammarSize.value) : Math.max(4, props.cardCount)))
const minQuestions = computed(() => Math.min(LIVE_LIMITS.questionCount[0], maxQuestions.value))
const canLaunch = computed(() => (isGrammar.value ? grammarSize.value >= 1 : props.cardCount >= 4) && !launching.value)
const isTeams = computed(() => form.mode !== 'CLASSIC')

async function launch() {
  if (!canLaunch.value) return
  launching.value = true
  try {
    const config = normalizeLiveConfig(form, isGrammar.value ? grammarSize.value : props.cardCount)
    // The exercise types belong to this topic: not remembered for the next game.
    try { localStorage.setItem(STORE, JSON.stringify({ ...config, groupId: null, grammarTypes: [] })) } catch {}
    const source = isGrammar.value ? { grammarTopicId: props.grammarTopicId } : { deckId: props.deckId }
    const grammarTypes = isGrammar.value && typeOptions.value.length && !allTypesChosen.value ? chosenTypes.value : []
    const res = await $fetch<{ pin: string }>('/api/vocab/live', { method: 'POST', body: { ...source, ...config, grammarTypes, questionCount: Math.min(form.questionCount, maxQuestions.value) } })
    open.value = false
    await navigateTo(`/teacher/vocabulary/live/${res.pin}`)
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    launching.value = false
  }
}

function winnerLabel(g: HistoryRow): string {
  if (g.mode !== 'CLASSIC' && g.summary?.teams?.[0]) {
    const tm = g.summary.teams[0]
    return `${tm.emoji} ${tm.name}`
  }
  return g.summary?.podium?.[0]?.name || '—'
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('vocabLive.launchTitle')"
    :description="deckTitle"
    :ui="{ content: 'sm:max-w-3xl' }"
  >
    <template #body>
      <div
        class="flex flex-col gap-5"
        data-testid="live-setup"
      >
        <UAlert
          v-if="!canLaunch && !launching"
          color="warning"
          variant="soft"
          icon="i-lucide-alert-triangle"
          :title="isGrammar ? (typeOptions.length && !chosenTypes.length ? t('vocabLive.pickTypesAlert') : t('vocabLive.minQuestionsAlert')) : t('vocabLive.minCardsAlert')"
        />

        <!-- Mode -->
        <div
          class="grid gap-2.5"
          :class="modeCards.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'"
        >
          <button
            v-for="m in modeCards"
            :key="m.value"
            type="button"
            class="rounded-xl border-2 p-3 text-start transition cursor-pointer flex flex-col gap-2"
            :class="form.mode === m.value ? 'border-primary bg-primary/5 shadow-sm' : 'border-default hover:border-accented bg-default'"
            :data-testid="`live-mode-${m.value}`"
            @click="form.mode = m.value"
          >
            <span
              class="grid place-items-center size-9 rounded-lg"
              :class="m.accent"
            >
              <UIcon
                :name="m.icon"
                class="size-5"
              />
            </span>
            <p class="font-extrabold text-sm text-highlighted">
              {{ m.title }}
            </p>
            <p class="text-xs text-muted leading-relaxed">
              {{ m.desc }}
            </p>
          </button>
        </div>

        <!-- Questions -->
        <section class="flex flex-col gap-3">
          <h3 class="text-xs font-extrabold uppercase tracking-wide text-muted">
            {{ t('vocabLive.secQuestions') }}
          </h3>
          <!-- A grammar game: the exercise types to play -->
          <div
            v-if="isGrammar && typeOptions.length"
            class="flex flex-col gap-2"
            data-testid="live-grammar-types"
          >
            <div class="flex items-center justify-between gap-3">
              <p
                id="live-types-label"
                class="text-sm font-medium text-default"
              >
                {{ t('vocabLive.exerciseTypes') }}
              </p>
              <UButton
                :label="allTypesChosen ? t('vocabLive.typesNone') : t('vocabLive.typesAll')"
                size="xs"
                color="neutral"
                variant="link"
                @click="chooseAllTypes"
              />
            </div>
            <div
              role="group"
              aria-labelledby="live-types-label"
              class="grid grid-cols-2 sm:grid-cols-3 gap-2"
            >
              <button
                v-for="o in typeOptions"
                :key="o.type"
                type="button"
                role="checkbox"
                :aria-checked="chosenTypes.includes(o.type)"
                class="rounded-lg border px-2.5 py-2 text-start flex items-center gap-2 transition cursor-pointer"
                :class="chosenTypes.includes(o.type) ? 'border-primary bg-primary/5 text-highlighted' : 'border-default text-muted hover:border-accented'"
                :data-testid="`live-type-${o.type}`"
                @click="toggleType(o.type)"
              >
                <UIcon
                  :name="chosenTypes.includes(o.type) ? 'i-lucide-square-check' : 'i-lucide-square'"
                  class="size-4 shrink-0"
                  :class="chosenTypes.includes(o.type) ? 'text-primary' : 'text-dimmed'"
                />
                <UIcon
                  :name="LMS_QUESTION_META[o.type].icon"
                  class="size-4 shrink-0"
                />
                <span class="text-sm font-semibold truncate flex-1">{{ t(`lmsq.${o.type}.label`) }}</span>
                <span class="text-xs font-mono text-muted shrink-0">{{ o.count }}</span>
              </button>
            </div>
          </div>
          <div
            v-if="!isGrammar"
            class="grid sm:grid-cols-2 gap-3"
          >
            <UFormField :label="t('vocabLive.promptType')">
              <USelect
                v-model="form.promptType"
                :items="promptItems"
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t('vocabLive.gameLang')">
              <USelect
                v-model="form.locale"
                :items="langItems"
                class="w-full"
              />
            </UFormField>
          </div>
          <div
            v-if="form.mode !== 'RELAY'"
            class="grid sm:grid-cols-2 gap-3"
          >
            <UFormField
              :label="t('vocabLive.questionCount')"
              :help="isGrammar ? t('vocabLive.grammarCountHelp', { n: grammarSize }) : t('vocabLive.questionCountHelp', { n: cardCount })"
            >
              <UInputNumber
                v-model="form.questionCount"
                :min="minQuestions"
                :max="maxQuestions"
                class="w-full"
                data-testid="live-question-count"
              />
            </UFormField>
            <UFormField
              :label="t('vocabLive.timePerQuestion')"
              :help="isGrammar ? t('vocabLive.grammarTimeHelp') : undefined"
            >
              <div class="flex flex-col gap-1.5">
                <UInputNumber
                  v-model="form.timePerQuestion"
                  :min="LIVE_LIMITS.timePerQuestion[0]"
                  :max="LIVE_LIMITS.timePerQuestion[1]"
                  :step="5"
                  class="w-full"
                  data-testid="live-time"
                />
                <div class="flex gap-1">
                  <UButton
                    v-for="s in timeChips"
                    :key="s"
                    :label="`${s}s`"
                    size="xs"
                    :color="form.timePerQuestion === s ? 'primary' : 'neutral'"
                    :variant="form.timePerQuestion === s ? 'soft' : 'ghost'"
                    @click="form.timePerQuestion = s"
                  />
                </div>
              </div>
            </UFormField>
          </div>
        </section>

        <!-- Pacing -->
        <section
          v-if="form.mode !== 'RELAY'"
          class="flex flex-col gap-3"
        >
          <h3 class="text-xs font-extrabold uppercase tracking-wide text-muted">
            {{ t('vocabLive.secPacing') }}
          </h3>
          <div class="rounded-xl ring ring-default p-3 flex flex-col gap-3">
            <USwitch
              v-model="form.autoAdvance"
              :label="t('vocabLive.autoAdvance')"
              :description="t('vocabLive.autoAdvanceHelp')"
              data-testid="live-auto"
            />
            <div class="grid sm:grid-cols-3 gap-3">
              <UFormField
                :label="t('vocabLive.revealSeconds')"
                :help="form.autoAdvance ? undefined : t('vocabLive.revealSecondsOff')"
              >
                <UInputNumber
                  v-model="form.revealSeconds"
                  :min="LIVE_LIMITS.revealSeconds[0]"
                  :max="LIVE_LIMITS.revealSeconds[1]"
                  :disabled="!form.autoAdvance"
                  class="w-full"
                />
              </UFormField>
              <UFormField :label="t('vocabLive.countdown')">
                <USelect
                  v-model="form.countdownSeconds"
                  :items="countdownItems"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                :label="t('vocabLive.gameMinutes')"
                :help="t('vocabLive.gameMinutesHelp')"
              >
                <UInputNumber
                  v-model="form.gameMinutes"
                  :min="0"
                  :max="LIVE_LIMITS.gameMinutes[1]"
                  class="w-full"
                />
              </UFormField>
            </div>
            <USwitch
              v-model="form.showLeaderboard"
              :label="t('vocabLive.showLeaderboard')"
              :description="t('vocabLive.showLeaderboardHelp')"
            />
          </div>
        </section>

        <!-- Relay goal -->
        <section
          v-else
          class="flex flex-col gap-3"
        >
          <h3 class="text-xs font-extrabold uppercase tracking-wide text-muted">
            {{ t('vocabLive.secRace') }}
          </h3>
          <div class="rounded-xl ring ring-default p-3 flex flex-col gap-3">
            <div class="grid sm:grid-cols-2 gap-3">
              <UFormField :label="t('vocabLive.relayGoal')">
                <USelect
                  v-model="form.relayGoal"
                  :items="relayGoalItems"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                v-if="form.relayGoal === 'TARGET'"
                :label="t('vocabLive.relayTarget')"
              >
                <UInputNumber
                  v-model="form.relayTarget"
                  :min="LIVE_LIMITS.relayTarget[0]"
                  :max="LIVE_LIMITS.relayTarget[1]"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                v-else
                :label="t('vocabLive.relayMinutes')"
              >
                <UInputNumber
                  v-model="form.relayMinutes"
                  :min="LIVE_LIMITS.relayMinutes[0]"
                  :max="LIVE_LIMITS.relayMinutes[1]"
                  class="w-full"
                />
              </UFormField>
            </div>
            <USwitch
              v-model="form.relayResetOnWrong"
              :label="t('vocabLive.relayResetOnWrong')"
              :description="t('vocabLive.relayResetOnWrongHint')"
            />
          </div>
        </section>

        <!-- Teams -->
        <section
          v-if="isTeams"
          class="flex flex-col gap-3"
        >
          <h3 class="text-xs font-extrabold uppercase tracking-wide text-muted">
            {{ t('vocabLive.secTeams') }}
          </h3>
          <URadioGroup
            v-model="form.teamSetup"
            :items="teamSetupItems"
            variant="card"
            orientation="horizontal"
            :ui="{ fieldset: 'grid sm:grid-cols-2 gap-2' }"
            data-testid="live-team-setup"
          />
          <div class="grid sm:grid-cols-2 gap-3">
            <UFormField
              v-if="form.teamSetup === 'BY_SIZE'"
              :label="t('vocabLive.teamSize')"
            >
              <UInputNumber
                v-model="form.teamSize"
                :min="LIVE_LIMITS.teamSize[0]"
                :max="LIVE_LIMITS.teamSize[1]"
                class="w-full"
              />
            </UFormField>
            <UFormField
              v-else
              :label="t('vocabLive.teamCount')"
            >
              <UInputNumber
                v-model="form.teamCount"
                :min="LIVE_LIMITS.teamCount[0]"
                :max="LIVE_LIMITS.teamCount[1]"
                class="w-full"
                data-testid="live-team-count"
              />
            </UFormField>
          </div>
        </section>

        <!-- Scoring -->
        <section
          v-if="form.mode !== 'RELAY'"
          class="flex flex-col gap-3"
        >
          <h3 class="text-xs font-extrabold uppercase tracking-wide text-muted">
            {{ t('vocabLive.secScoring') }}
          </h3>
          <URadioGroup
            v-model="form.scoring"
            :items="scoringItems"
            variant="card"
            orientation="horizontal"
            :ui="{ fieldset: 'grid sm:grid-cols-3 gap-2' }"
          />
          <USwitch
            v-model="form.safeStreak"
            :label="t('vocabLive.safeStreak')"
            :description="t('vocabLive.safeStreakHelp')"
          />
        </section>

        <!-- Who plays -->
        <section class="flex flex-col gap-3">
          <h3 class="text-xs font-extrabold uppercase tracking-wide text-muted">
            {{ t('vocabLive.secRoom') }}
          </h3>
          <div class="grid sm:grid-cols-2 gap-3">
            <UFormField
              :label="t('vocabLive.whoPlays')"
              :help="form.groupId ? t('vocabLive.classModeHelp') : t('vocabLive.anyoneHelp')"
            >
              <USelect
                v-model="form.groupId"
                :items="groupItems"
                class="w-full"
                data-testid="live-group"
              />
            </UFormField>
            <UFormField
              :label="t('vocabLive.maxPlayers')"
              :help="t('vocabLive.maxPlayersHelp')"
            >
              <UInputNumber
                v-model="form.maxPlayers"
                :min="LIVE_LIMITS.maxPlayers[0]"
                :max="LIVE_LIMITS.maxPlayers[1]"
                class="w-full"
                data-testid="live-max-players"
              />
            </UFormField>
          </div>
          <USwitch
            v-model="form.allowLateJoin"
            :label="t('vocabLive.allowLateJoin')"
            :description="t('vocabLive.allowLateJoinHelp')"
          />
        </section>

        <!-- Recent games -->
        <div
          v-if="history.length"
          class="flex flex-col gap-2 pt-2 border-t border-default"
        >
          <p class="text-xs font-extrabold uppercase tracking-wide text-muted">
            {{ t('vocabLive.recentGames') }}
          </p>
          <div class="divide-y divide-default rounded-lg border border-default overflow-hidden">
            <div
              v-for="g in history"
              :key="g.id"
              class="px-3 py-2 flex items-center justify-between gap-2 text-xs bg-default"
            >
              <div class="flex items-center gap-2 min-w-0">
                <UBadge
                  :label="g.mode === 'RELAY' ? t('vocabLive.modeRelay') : g.mode === 'TEAM_BATTLE' ? t('vocabLive.modeTeamBattle') : t('vocabLive.modeClassic')"
                  color="primary"
                  variant="soft"
                  size="xs"
                />
                <span class="font-semibold text-highlighted truncate">🏆 {{ winnerLabel(g) }}</span>
              </div>
              <div class="flex items-center gap-2 text-muted shrink-0">
                <span>{{ g.playerCount }} {{ t('vocabLive.playersShort') }}</span>
                <span>{{ new Date(g.createdAt).toLocaleDateString() }}</span>
                <UButton
                  :to="`/api/vocab/live/games/${g.id}/results.csv`"
                  external
                  download
                  icon="i-lucide-download"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  :aria-label="t('vocabLive.downloadCsv')"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <template #footer>
      <div class="flex justify-end gap-2 w-full">
        <UButton
          :label="t('common.cancel')"
          color="neutral"
          variant="ghost"
          @click="open = false"
        />
        <UButton
          :label="t('vocabLive.createRoom')"
          icon="i-lucide-radio"
          color="primary"
          :loading="launching"
          :disabled="!canLaunch"
          data-testid="launch-live-game"
          @click="launch"
        />
      </div>
    </template>
  </UModal>
</template>
