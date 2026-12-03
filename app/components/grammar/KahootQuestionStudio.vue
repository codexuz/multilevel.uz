<script setup lang="ts">
import type { LmsQuestionDto, LmsQuestionType } from '#shared/utils/lms'
import type { KahootThemeId } from '#shared/utils/kahoot-themes'

interface EditableGame {
  id: string
  title: string
  position: number
  questions: LmsQuestionDto[]
}

const props = defineProps<{
  topicId: string
  games: EditableGame[]
}>()

const emit = defineEmits<{ refresh: [] }>()

const { t } = useI18n()
const toast = useToast()
const { confirm } = useDialogs()

const themeId = ref<KahootThemeId>('standard')
const themeObj = computed(() => getKahootTheme(themeId.value))
const rightPanel = ref<'properties' | 'themes' | null>('properties')

const activeGameId = ref<string>(props.games[0]?.id ?? '')
watch(() => props.games, (list) => {
  if (!list.some(g => g.id === activeGameId.value)) {
    activeGameId.value = list[0]?.id ?? ''
  }
}, { immediate: true })

const activeGame = computed(() => props.games.find(g => g.id === activeGameId.value) ?? null)

const selectedQId = ref<string | 'new'>(activeGame.value?.questions[0]?.id ?? 'new')
const newInitialType = ref<LmsQuestionType>('SINGLE_CHOICE')

watch(activeGame, (g) => {
  if (!g) {
    selectedQId.value = 'new'
    return
  }
  if (selectedQId.value !== 'new' && !g.questions.some(q => q.id === selectedQId.value)) {
    selectedQId.value = g.questions[0]?.id ?? 'new'
  } else if (selectedQId.value === 'new' && g.questions.length) {
    selectedQId.value = g.questions[0]!.id
  }
}, { immediate: true })

const selectedQuestion = computed(() => {
  if (selectedQId.value === 'new' || !activeGame.value) return null
  return activeGame.value.questions.find(q => q.id === selectedQId.value) ?? null
})

// ---- Inline Kahoot visual canvas for SINGLE_CHOICE / MCQ ----
const isChoiceSlide = computed(() => {
  const tp = selectedQuestion.value?.type ?? newInitialType.value
  return tp === 'SINGLE_CHOICE' || tp === 'MCQ'
})

const slidePrompt = ref('')
const slideType = ref<'SINGLE_CHOICE' | 'MCQ'>('SINGLE_CHOICE')
const slideOptions = ref<Array<{ key: string, text: string }>>([
  { key: 'A', text: '' },
  { key: 'B', text: '' },
  { key: 'C', text: '' },
  { key: 'D', text: '' }
])
const slideCorrect = ref<string[]>(['A'])
const slideExplanation = ref('')
const slidePoints = ref(1)

function syncSlideForm() {
  const q = selectedQuestion.value
  if (!q) {
    slideType.value = newInitialType.value === 'MCQ' ? 'MCQ' : 'SINGLE_CHOICE'
    slidePrompt.value = ''
    slideOptions.value = [{ key: 'A', text: '' }, { key: 'B', text: '' }, { key: 'C', text: '' }, { key: 'D', text: '' }]
    slideCorrect.value = ['A']
    slideExplanation.value = ''
    slidePoints.value = 1
    return
  }
  if (q.type === 'SINGLE_CHOICE' || q.type === 'MCQ') {
    slideType.value = q.type
    slidePrompt.value = q.prompt
    const opts = q.config?.options ?? []
    slideOptions.value = ['A', 'B', 'C', 'D'].map((key, idx) => ({
      key,
      text: String(opts[idx]?.text ?? '')
    }))
    slideCorrect.value = Array.isArray(q.acceptedAnswers) && q.acceptedAnswers.length
      ? q.acceptedAnswers.map(k => String(k).toUpperCase())
      : ['A']
    slideExplanation.value = q.explanation ?? ''
    slidePoints.value = q.points ?? 1
  }
}

watch([selectedQuestion, selectedQId, newInitialType], () => syncSlideForm(), { immediate: true })

function toggleCorrect(key: string) {
  if (slideType.value === 'SINGLE_CHOICE') {
    slideCorrect.value = [key]
  } else if (slideCorrect.value.includes(key)) {
    if (slideCorrect.value.length > 1) slideCorrect.value = slideCorrect.value.filter(k => k !== key)
  } else {
    slideCorrect.value = [...slideCorrect.value, key]
  }
}

const savingSlide = ref(false)
async function saveChoiceSlide() {
  if (!activeGame.value) return
  const filled = slideOptions.value.filter(o => o.text.trim())
  if (!slidePrompt.value.trim() || filled.length < 2) {
    toast.add({ title: t('studio.needQuestionAndOptions'), color: 'warning' })
    return
  }
  const validKeys = filled.map(o => o.key)
  const accepted = slideCorrect.value.filter(k => validKeys.includes(k))
  if (!accepted.length) accepted.push(validKeys[0]!)

  savingSlide.value = true
  try {
    const payload = {
      type: slideType.value,
      prompt: slidePrompt.value.trim(),
      config: { options: filled.map(o => ({ key: o.key, text: o.text.trim() })) },
      acceptedAnswers: accepted,
      explanation: slideExplanation.value.trim() || null,
      points: slidePoints.value
    }
    if (selectedQuestion.value) {
      await $fetch(`/api/teacher/grammar/questions/${selectedQuestion.value.id}`, { method: 'PATCH', body: payload })
      toast.add({ title: t('grammar.saved'), color: 'success', icon: 'i-lucide-check' })
    } else {
      const created = await $fetch<{ id: string }>(`/api/teacher/grammar/games/${activeGame.value.id}/questions`, { method: 'POST', body: payload })
      selectedQId.value = created.id
      toast.add({ title: t('qe.added'), color: 'success', icon: 'i-lucide-check' })
    }
    emit('refresh')
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    savingSlide.value = false
  }
}

// ---- Add / delete games & questions ----
const addingGame = ref(false)
async function addPresetGame(title: string, initialType: LmsQuestionType) {
  addingGame.value = true
  try {
    const g = await $fetch<{ id: string }>(`/api/teacher/grammar/${props.topicId}/games`, { method: 'POST', body: { title } })
    activeGameId.value = g.id
    newInitialType.value = initialType
    selectedQId.value = 'new'
    emit('refresh')
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    addingGame.value = false
  }
}

async function deleteActiveGame() {
  if (!activeGame.value) return
  if (!await confirm({ title: t('grammar.deleteGame'), description: activeGame.value.title, confirmLabel: t('grammar.deleteGame'), color: 'error' })) return
  try {
    await $fetch(`/api/teacher/grammar/games/${activeGame.value.id}`, { method: 'DELETE' })
    emit('refresh')
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  }
}

async function deleteSlide(q: LmsQuestionDto) {
  try {
    await $fetch(`/api/teacher/grammar/questions/${q.id}`, { method: 'DELETE' })
    if (selectedQId.value === q.id) selectedQId.value = 'new'
    emit('refresh')
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  }
}

function addNewSlide(type?: LmsQuestionType) {
  newInitialType.value = type ?? (activeGame.value?.questions[0]?.type as LmsQuestionType) ?? 'SINGLE_CHOICE'
  selectedQId.value = 'new'
}

function onNonChoiceSaved() {
  emit('refresh')
  if (selectedQId.value === 'new') {
    toast.add({ title: t('qe.added'), color: 'success' })
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <!-- Top Game Switcher + Quick-Add Preset Games Bar -->
    <div class="flex flex-wrap items-center gap-2">
      <div class="flex flex-wrap items-center gap-1.5 flex-1">
        <UButton
          v-for="g in games"
          :key="g.id"
          :label="`${g.title} (${g.questions.length})`"
          :icon="grammarGameIcon(g.questions[0]?.type)"
          size="sm"
          :color="activeGameId === g.id ? 'primary' : 'neutral'"
          :variant="activeGameId === g.id ? 'solid' : 'outline'"
          @click="activeGameId = g.id"
        />
      </div>

      <UDropdownMenu
        :items="[GRAMMAR_GAME_KINDS.map(k => ({ label: k.title, icon: k.icon, onSelect: () => addPresetGame(k.title, k.type) }))]"
      >
        <UButton
          :label="t('grammar.addGame')"
          icon="i-lucide-plus"
          trailing-icon="i-lucide-chevron-down"
          color="primary"
          variant="soft"
          size="sm"
          :loading="addingGame"
        />
      </UDropdownMenu>
      <UButton
        v-if="activeGame"
        icon="i-lucide-trash-2"
        color="error"
        variant="ghost"
        size="sm"
        :aria-label="t('grammar.deleteGame')"
        @click="deleteActiveGame"
      />
    </div>

    <UEmpty
      v-if="!activeGame"
      icon="i-lucide-gamepad-2"
      :title="t('grammar.noGamesTitle')"
      :description="t('grammar.noGamesDesc')"
      :actions="GRAMMAR_GAME_KINDS.slice(0, 3).map(k => ({ label: k.title, icon: k.icon, onClick: () => addPresetGame(k.title, k.type) }))"
    />

    <!-- 3-Column Kahoot Question Studio -->
    <div
      v-else
      class="rounded-2xl border border-default overflow-hidden bg-default shadow-sm grid lg:grid-cols-[13rem_1fr_auto] min-h-[36rem]"
    >
      <!-- LEFT RAIL: Numbered Slide Strip -->
      <aside class="border-b lg:border-b-0 lg:border-e border-default bg-elevated/30 flex flex-col max-h-56 lg:max-h-[44rem]">
        <div class="flex-1 overflow-y-auto p-2.5 flex lg:flex-col gap-2">
          <div
            v-for="(q, idx) in activeGame.questions"
            :key="q.id"
            class="group rounded-xl border-2 p-2.5 bg-default cursor-pointer transition shrink-0 w-44 lg:w-full"
            :class="selectedQId === q.id ? 'border-primary ring-2 ring-primary/20' : 'border-default hover:border-accented'"
            @click="selectedQId = q.id"
          >
            <div class="flex items-center justify-between gap-1 text-[10px] font-bold text-muted mb-1">
              <span class="truncate">{{ idx + 1 }} · {{ t(`lmsq.${q.type}.label`) }}</span>
              <button
                type="button"
                class="opacity-0 group-hover:opacity-100 text-muted hover:text-error cursor-pointer"
                @click.stop="deleteSlide(q)"
              >
                <UIcon
                  name="i-lucide-trash-2"
                  class="size-3.5"
                />
              </button>
            </div>
            <p class="font-bold text-xs text-highlighted line-clamp-2">
              {{ q.prompt || q.context || '—' }}
            </p>
          </div>

          <div
            v-if="selectedQId === 'new'"
            class="rounded-xl border-2 border-dashed border-primary bg-primary/5 p-2.5 shrink-0 w-44 lg:w-full"
          >
            <p class="text-[10px] font-bold text-primary">
              {{ activeGame.questions.length + 1 }} · {{ t('studio.newSlide') }}
            </p>
            <p class="text-xs font-extrabold text-highlighted truncate mt-0.5">
              {{ slidePrompt || t(`lmsq.${newInitialType}.label`) }}
            </p>
          </div>
        </div>

        <div class="p-2.5 border-t border-default bg-default">
          <UButton
            :label="t('grammar.addQuestion')"
            icon="i-lucide-plus"
            color="primary"
            block
            size="sm"
            @click="addNewSlide()"
          />
        </div>
      </aside>

      <!-- CENTER THEMED LIVE CANVAS -->
      <main
        class="p-4 sm:p-6 flex flex-col items-center justify-center overflow-y-auto"
        :style="{ background: themeObj.canvasStyle }"
      >
        <!-- Inline Kahoot Choice Canvas for SINGLE_CHOICE & MCQ -->
        <form
          v-if="isChoiceSlide"
          class="w-full max-w-3xl flex flex-col gap-4"
          @submit.prevent="saveChoiceSlide"
        >
          <div class="rounded-xl bg-white text-slate-900 shadow-lg px-4 py-3.5">
            <input
              v-model="slidePrompt"
              type="text"
              :placeholder="t('studio.startTypingQuestion')"
              class="w-full bg-transparent text-center text-lg sm:text-2xl font-black text-slate-900 placeholder:text-slate-400 focus:outline-none"
            >
          </div>

          <div class="grid sm:grid-cols-2 gap-3">
            <div
              v-for="(opt, idx) in slideOptions"
              :key="opt.key"
              class="rounded-xl bg-white text-slate-900 shadow-md p-2 flex items-center gap-2.5"
            >
              <span
                class="grid place-items-center w-10 h-12 rounded-lg text-white text-lg font-black shrink-0"
                :class="KAHOOT_TILES[idx % 4]!.bg"
              >
                {{ KAHOOT_TILES[idx % 4]!.shape }}
              </span>
              <input
                v-model="opt.text"
                type="text"
                :placeholder="t('studio.addAnswerN', { n: idx + 1 })"
                class="flex-1 bg-transparent text-sm sm:text-base font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none min-w-0"
              >
              <button
                type="button"
                class="size-8 rounded-full border-2 grid place-items-center transition shrink-0 cursor-pointer"
                :class="slideCorrect.includes(opt.key)
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-300 text-transparent hover:border-emerald-500'"
                :title="t('studio.markCorrect')"
                @click="toggleCorrect(opt.key)"
              >
                <UIcon
                  name="i-lucide-check"
                  class="size-4"
                />
              </button>
            </div>
          </div>

          <div class="flex justify-center pt-1">
            <UButton
              type="submit"
              :label="selectedQuestion ? t('common.save') : t('grammar.addQuestion')"
              icon="i-lucide-check"
              size="lg"
              color="neutral"
              variant="solid"
              class="bg-slate-900 text-white hover:bg-slate-800 px-8 font-extrabold shadow-lg"
              :loading="savingSlide"
            />
          </div>
        </form>

        <!-- Full LMS Question Editor inside clean stage card for Build/Error/Sort/Match/Gap types -->
        <div
          v-else
          class="w-full max-w-3xl rounded-2xl bg-default text-default p-4 sm:p-6 shadow-xl border border-default"
        >
          <LmsQuestionEditor
            :key="selectedQuestion?.id ?? `new-${activeGame.id}-${newInitialType}`"
            :exercise-id="activeGame.id"
            :question="selectedQuestion"
            :initial-type="newInitialType"
            :allowed-types="GRAMMAR_QUESTION_TYPES"
            :create-url="`/api/teacher/grammar/games/${activeGame.id}/questions`"
            :update-url="selectedQuestion ? `/api/teacher/grammar/questions/${selectedQuestion.id}` : undefined"
            @saved="onNonChoiceSaved"
            @close="selectedQId = activeGame.questions[0]?.id ?? 'new'"
          />
        </div>
      </main>

      <!-- RIGHT INSPECTOR RAIL -->
      <div class="flex border-t lg:border-t-0 lg:border-s border-default bg-default">
        <aside
          v-if="rightPanel"
          class="w-full lg:w-64 p-4 border-e border-default flex flex-col gap-4"
        >
          <template v-if="rightPanel === 'properties'">
            <p class="font-extrabold text-sm text-highlighted">
              {{ t('studio.properties') }}
            </p>

            <UFormField
              v-if="!selectedQuestion"
              :label="t('qe.type')"
            >
              <USelect
                v-model="newInitialType"
                :items="GRAMMAR_QUESTION_TYPES.map(tp => ({ label: t(`lmsq.${tp}.label`), value: tp }))"
                class="w-full"
              />
            </UFormField>

            <template v-if="isChoiceSlide">
              <UFormField :label="t('studio.answerOptions')">
                <USelect
                  v-model="slideType"
                  :items="[
                    { label: t('studio.singleSelect'), value: 'SINGLE_CHOICE' },
                    { label: t('studio.multiSelect'), value: 'MCQ' }
                  ]"
                  class="w-full"
                />
              </UFormField>
              <UFormField :label="t('qe.points')">
                <UInputNumber
                  v-model="slidePoints"
                  :min="1"
                  :max="10"
                  class="w-full"
                />
              </UFormField>
              <UFormField :label="t('qe.explanation')">
                <UTextarea
                  v-model="slideExplanation"
                  :rows="3"
                  class="w-full"
                />
              </UFormField>
            </template>
          </template>

          <template v-else-if="rightPanel === 'themes'">
            <p class="font-extrabold text-sm text-highlighted">
              {{ t('studio.themes') }}
            </p>
            <div class="grid grid-cols-2 gap-2">
              <button
                v-for="th in KAHOOT_THEMES"
                :key="th.id"
                type="button"
                class="rounded-xl overflow-hidden border-2 cursor-pointer transition"
                :class="themeId === th.id ? 'border-primary ring-2 ring-primary/30' : 'border-default'"
                @click="themeId = th.id"
              >
                <div
                  class="h-11 w-full"
                  :style="{ background: th.swatchStyle }"
                />
                <div
                  class="px-1.5 py-1 text-[10px] font-bold text-white text-center"
                  :style="{ backgroundColor: th.barColor }"
                >
                  {{ th.label }}
                </div>
              </button>
            </div>
          </template>
        </aside>

        <nav class="hidden lg:flex flex-col items-center gap-1 p-1.5 w-14 bg-elevated/30 shrink-0">
          <button
            type="button"
            class="w-full py-2.5 rounded-lg flex flex-col items-center gap-1 text-[10px] font-bold transition cursor-pointer"
            :class="rightPanel === 'properties' ? 'bg-primary/10 text-primary ring-1 ring-primary' : 'text-muted hover:text-highlighted'"
            @click="rightPanel = rightPanel === 'properties' ? null : 'properties'"
          >
            <UIcon
              name="i-lucide-sliders-horizontal"
              class="size-4"
            />
            <span>{{ t('studio.propsShort') }}</span>
          </button>
          <button
            type="button"
            class="w-full py-2.5 rounded-lg flex flex-col items-center gap-1 text-[10px] font-bold transition cursor-pointer"
            :class="rightPanel === 'themes' ? 'bg-primary/10 text-primary ring-1 ring-primary' : 'text-muted hover:text-highlighted'"
            @click="rightPanel = rightPanel === 'themes' ? null : 'themes'"
          >
            <UIcon
              name="i-lucide-palette"
              class="size-4"
            />
            <span>{{ t('studio.themes') }}</span>
          </button>
        </nav>
      </div>
    </div>
  </div>
</template>
