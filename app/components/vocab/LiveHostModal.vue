<script setup lang="ts">
import type { VocabLiveMode, VocabLivePrompt } from '#shared/utils/vocab-live'

const props = defineProps<{
  deckId: string
  deckTitle: string
  cardCount: number
}>()

const open = defineModel<boolean>('open', { default: false })
const { t, locale } = useI18n()
const toast = useToast()

const form = reactive<{
  mode: VocabLiveMode
  promptType: VocabLivePrompt
  locale: 'uz' | 'ru' | 'en'
  questionCount: number
  timePerQuestion: number
  teamSize: number
  relayTarget: number
  relayResetOnWrong: boolean
}>({
  mode: 'CLASSIC',
  promptType: 'EN_TO_LOCAL',
  locale: locale.value === 'ru' ? 'ru' : locale.value === 'en' ? 'en' : 'uz',
  questionCount: 12,
  timePerQuestion: 15,
  teamSize: 3,
  relayTarget: 10,
  relayResetOnWrong: false
})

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

const history = ref<HistoryRow[]>([])
const loadingHistory = ref(false)
const launching = ref(false)

watch(open, async (isOpen) => {
  if (!isOpen) return
  form.questionCount = Math.min(Math.max(4, props.cardCount), Math.max(4, Math.min(12, props.cardCount)))
  form.locale = locale.value === 'ru' ? 'ru' : locale.value === 'en' ? 'en' : 'uz'
  if (!props.deckId) return
  loadingHistory.value = true
  try {
    const res = await $fetch<{ games: HistoryRow[] }>('/api/vocab/live/history', { query: { deckId: props.deckId } })
    history.value = res.games.filter(g => g.status === 'FINISHED').slice(0, 5)
  } catch {
    history.value = []
  } finally {
    loadingHistory.value = false
  }
})

const modeCards = computed(() => [
  {
    value: 'CLASSIC' as const,
    icon: 'i-lucide-zap',
    title: t('vocabLive.modeClassic'),
    desc: t('vocabLive.modeClassicDesc'),
    accent: 'text-amber-500 bg-amber-500/10'
  },
  {
    value: 'TEAM_BATTLE' as const,
    icon: 'i-lucide-shield',
    title: t('vocabLive.modeTeamBattle'),
    desc: t('vocabLive.modeTeamBattleDesc'),
    accent: 'text-blue-500 bg-blue-500/10'
  },
  {
    value: 'RELAY' as const,
    icon: 'i-lucide-users',
    title: t('vocabLive.modeRelay'),
    desc: t('vocabLive.modeRelayDesc'),
    accent: 'text-emerald-500 bg-emerald-500/10'
  }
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

const timeItems = [10, 15, 20, 30].map(s => ({ label: `${s}s`, value: s }))
const teamSizeItems = [2, 3, 4, 5].map(n => ({ label: String(n), value: n }))
const relayTargetItems = [8, 10, 12, 15].map(n => ({ label: String(n), value: n }))

const maxQuestions = computed(() => Math.max(4, props.cardCount))
const canLaunch = computed(() => props.cardCount >= 4 && !launching.value)

async function launch() {
  if (!canLaunch.value) return
  launching.value = true
  try {
    const res = await $fetch<{ pin: string }>('/api/vocab/live', {
      method: 'POST',
      body: {
        deckId: props.deckId,
        ...form
      }
    })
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
    :ui="{ content: 'sm:max-w-2xl' }"
  >
    <template #body>
      <div class="flex flex-col gap-5">
        <UAlert
          v-if="cardCount < 4"
          color="warning"
          variant="soft"
          icon="i-lucide-alert-triangle"
          :title="t('vocabLive.minCardsAlert')"
        />

        <!-- Mode picker -->
        <div class="flex flex-col gap-2">
          <p class="text-sm font-bold text-highlighted">
            {{ t('vocabLive.chooseMode') }}
          </p>
          <div class="grid sm:grid-cols-3 gap-2.5">
            <button
              v-for="m in modeCards"
              :key="m.value"
              type="button"
              class="rounded-xl border-2 p-3 text-start transition cursor-pointer flex flex-col gap-2"
              :class="form.mode === m.value
                ? 'border-primary bg-primary/5 shadow-sm'
                : 'border-default hover:border-accented bg-default'"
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
        </div>

        <!-- Prompt & language -->
        <div class="grid sm:grid-cols-2 gap-3">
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

        <!-- Mode-specific controls -->
        <div
          v-if="form.mode !== 'RELAY'"
          class="grid sm:grid-cols-3 gap-3"
        >
          <UFormField :label="t('vocabLive.questionCount')">
            <UInput
              v-model.number="form.questionCount"
              type="number"
              :min="4"
              :max="maxQuestions"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('vocabLive.timePerQuestion')">
            <USelect
              v-model="form.timePerQuestion"
              :items="timeItems"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-if="form.mode === 'TEAM_BATTLE'"
            :label="t('vocabLive.teamSize')"
          >
            <USelect
              v-model="form.teamSize"
              :items="teamSizeItems"
              class="w-full"
            />
          </UFormField>
        </div>

        <div
          v-else
          class="flex flex-col gap-3 rounded-xl bg-elevated/60 p-3.5 border border-default"
        >
          <div class="grid sm:grid-cols-2 gap-3">
            <UFormField :label="t('vocabLive.teamSize')">
              <USelect
                v-model="form.teamSize"
                :items="teamSizeItems"
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t('vocabLive.relayTarget')">
              <USelect
                v-model="form.relayTarget"
                :items="relayTargetItems"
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

        <!-- Recent live game history -->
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
                <span class="font-semibold text-highlighted truncate">
                  🏆 {{ winnerLabel(g) }}
                </span>
              </div>
              <div class="flex items-center gap-3 text-muted shrink-0">
                <span>{{ g.playerCount }} {{ t('vocabLive.playersShort') }}</span>
                <span>{{ new Date(g.createdAt).toLocaleDateString() }}</span>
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
