<script setup lang="ts">
import type { LmsQuestionDto, LmsQuestionType } from '#shared/utils/lms'
import type { GrammarLevel, GrammarStatus } from '#shared/utils/grammar'
import type { KahootThemeId } from '#shared/utils/kahoot-themes'
import type { ContentSettings } from './SettingsModal.vue'

/**
 * A grammar topic in the authoring studio: the rule first on the rail, then each game with its
 * questions. The canvas edits the selected slide. A choice question is laid out on the Kahoot tiles
 * there, each with an optional picture; the other kinds use the question editor. The AI writes the rule
 * and games, and Results shows the homework.
 */
export interface EditableGame { id: string, title: string, position: number, questions: LmsQuestionDto[] }
export interface EditableTopic {
  id: string
  slug: string
  level: GrammarLevel
  title: string
  summary: string | null
  explanation: string | null
  mistakes: string | null
  position: number
  status: GrammarStatus
  visibility: string
  theme: string | null
  coverUrl: string | null
  backgroundUrl: string | null
  reviewNote: string | null
  author: string | null
  games: EditableGame[]
}
const props = defineProps<{ topic: EditableTopic }>()
const emit = defineEmits<{ refresh: [], replace: [topic: EditableTopic] }>()
const { t } = useI18n()
const toast = useToast()
const { confirm } = useDialogs()
const { isAdmin } = useMe()
const route = useRoute()
const router = useRouter()
const { state: saveState, run } = useStudioSave()

// ---- the topic ----
const title = ref(props.topic.title)
const theme = ref<KahootThemeId>(normalizeKahootTheme(props.topic.theme))
watch(() => props.topic, (tp) => {
  title.value = tp.title
  theme.value = normalizeKahootTheme(tp.theme)
})
const visibility = computed(() => normalizeVisibility(props.topic.visibility))
async function patchTopic(body: Record<string, unknown>) {
  const updated = await run(() => $fetch<EditableTopic>(`/api/teacher/grammar/${props.topic.id}`, { method: 'PATCH', body }))
  if (updated) emit('replace', updated)
  return !!updated
}
async function saveTitle() {
  const clean = title.value.trim()
  if (!clean) {
    title.value = props.topic.title
    return
  }
  if (clean !== props.topic.title) await patchTopic({ title: clean })
}
function pickTheme(id: KahootThemeId) {
  theme.value = id
  patchTopic({ theme: id })
}
const settings = computed<ContentSettings>(() => ({
  title: props.topic.title,
  description: props.topic.summary ?? '',
  level: props.topic.level,
  visibility: visibility.value,
  coverUrl: props.topic.coverUrl,
  backgroundUrl: props.topic.backgroundUrl
}))
const settingsOpen = ref(false)
const settingsTab = ref<'basic' | 'sharing'>('basic')
const settingsSaving = ref(false)
function openSettings(tab: 'basic' | 'sharing' = 'basic') {
  settingsTab.value = tab
  settingsOpen.value = true
}
async function saveSettings(v: ContentSettings) {
  settingsSaving.value = true
  const ok = await patchTopic({ title: v.title, summary: v.description, level: v.level ?? props.topic.level, visibility: v.visibility, coverUrl: v.coverUrl, backgroundUrl: v.backgroundUrl })
  settingsSaving.value = false
  if (ok) {
    settingsOpen.value = false
    rule.summary = v.description
  }
}
async function setVisibility(v: 'PRIVATE' | 'PUBLIC') {
  if (v === 'PRIVATE' && featured.value && !await confirm({ title: t('authoring.grammar.makePrivate'), description: t('authoring.grammar.makePrivateText'), confirmLabel: t('authoring.grammar.makePrivate') })) return
  await patchTopic({ visibility: v })
}
async function removeTopic() {
  if (!await confirm({ title: t('authoring.deleteTopic'), description: t('grammar.deleteTopicConfirm'), confirmLabel: t('authoring.deleteTopic'), color: 'error' })) return
  try {
    await $fetch(`/api/teacher/grammar/${props.topic.id}`, { method: 'DELETE' })
    await navigateTo('/teacher/library?kind=GRAMMAR')
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  }
}

// ---- the Grammar Island ----
const featured = computed(() => props.topic.status === 'PUBLISHED')
const islandBadge = computed(() => {
  const s = props.topic.status
  if (s === 'PUBLISHED') return { label: t('authoring.grammar.onIsland'), icon: 'i-lucide-star', color: 'success' as const }
  if (s === 'PENDING') return { label: t('authoring.grammar.waiting'), icon: 'i-lucide-hourglass', color: 'warning' as const }
  if (s === 'REJECTED') return { label: t('authoring.grammar.notFeatured'), icon: 'i-lucide-circle-x', color: 'error' as const }
  return null
})
const suggesting = ref(false)
async function suggest() {
  suggesting.value = true
  await flushRule()
  try {
    const updated = await $fetch<EditableTopic>(`/api/teacher/grammar/${props.topic.id}/submit`, { method: 'POST' })
    emit('replace', updated)
    toast.add({ title: updated.status === 'PUBLISHED' ? t('authoring.grammar.featuredToast') : t('authoring.grammar.suggestedToast'), color: 'success', icon: 'i-lucide-check' })
  } catch (e) {
    toast.add({ title: t('authoring.grammar.notSuggested'), description: errorMessage(e), color: 'error' })
  } finally {
    suggesting.value = false
  }
}
const pdfBusy = ref(false)
async function worksheet() {
  pdfBusy.value = true
  try {
    const ws = await $fetch<GrammarWorksheetData>(`/api/grammar/${encodeURIComponent(props.topic.slug)}/worksheet`)
    await downloadGrammarWorksheetPdf(ws)
  } catch (e) {
    toast.add({ title: t('grammar.pdfFailed'), description: errorMessage(e), color: 'error' })
  } finally {
    pdfBusy.value = false
  }
}
const extraMenu = computed(() => [
  { label: t('grammar.downloadPdf'), icon: 'i-lucide-file-down', onSelect: worksheet, disabled: pdfBusy.value },
  ...(props.topic.status === 'PUBLISHED' || props.topic.status === 'PENDING'
    ? []
    : [{ label: isAdmin.value ? t('authoring.grammar.feature') : t('authoring.grammar.suggest'), icon: 'i-lucide-star', onSelect: suggest }])
])

// ---- views, panels and dialogs ----
const view = ref<'create' | 'results'>(route.query.view === 'results' ? 'results' : 'create')
watch(view, v => router.replace({ query: { ...route.query, view: v === 'results' ? 'results' : undefined } }))
const panel = ref<'ai' | 'themes' | 'properties' | null>(props.topic.games.length ? 'properties' : 'ai')
const assignOpen = ref(false)
const homework = ref<{ refresh: () => void } | null>(null)
const liveOpen = ref(false)
const questionCount = computed(() => props.topic.games.reduce((n, g) => n + g.questions.length, 0))
/** The topic's questions by exercise type (a live game asks the types the host picks). */
const typeCounts = computed(() => {
  const counts: Partial<Record<LmsQuestionType, number>> = {}
  for (const g of props.topic.games) for (const q of g.questions) counts[q.type as LmsQuestionType] = (counts[q.type as LmsQuestionType] ?? 0) + 1
  return counts
})
const tooFew = computed(() => questionCount.value < MIN_GRAMMAR_QUESTIONS ? t('authoring.needQuestions', { n: MIN_GRAMMAR_QUESTIONS }) : null)

// ---- the rule (autosaved) ----
const rule = reactive({ summary: props.topic.summary ?? '', explanation: props.topic.explanation ?? '', mistakes: props.topic.mistakes ?? '' })
watch(() => props.topic.id, () => Object.assign(rule, { summary: props.topic.summary ?? '', explanation: props.topic.explanation ?? '', mistakes: props.topic.mistakes ?? '' }))
let ruleTimer: ReturnType<typeof setTimeout> | null = null
const ruleDirty = () => rule.summary !== (props.topic.summary ?? '') || rule.explanation !== (props.topic.explanation ?? '') || rule.mistakes !== (props.topic.mistakes ?? '')
async function flushRule() {
  if (ruleTimer) clearTimeout(ruleTimer)
  ruleTimer = null
  if (ruleDirty()) await patchTopic({ ...rule })
}
watch(rule, () => {
  if (ruleTimer) clearTimeout(ruleTimer)
  ruleTimer = setTimeout(flushRule, 1200)
})
onBeforeUnmount(() => {
  if (ruleDirty()) void flushRule()
})

// ---- the selected slide ----
type Sel = { kind: 'rule' } | { kind: 'question', gameId: string, id: string | 'new' }
const sel = ref<Sel>({ kind: 'rule' })
const newType = ref<LmsQuestionType>('SINGLE_CHOICE')
const game = computed(() => sel.value.kind === 'question' ? props.topic.games.find(g => g.id === (sel.value as { gameId: string }).gameId) ?? null : null)
const question = computed(() => {
  const s = sel.value
  return s.kind === 'question' && s.id !== 'new' ? game.value?.questions.find(q => q.id === s.id) ?? null : null
})
watch(() => props.topic.games, (games) => {
  const s = sel.value
  if (s.kind !== 'question') return
  const g = games.find(x => x.id === s.gameId)
  if (!g) sel.value = { kind: 'rule' }
  else if (s.id !== 'new' && !g.questions.some(q => q.id === s.id)) sel.value = { kind: 'question', gameId: g.id, id: g.questions[0]?.id ?? 'new' }
})
async function selectRule() {
  await saveChoice()
  sel.value = { kind: 'rule' }
}
async function selectQuestion(gameId: string, id: string | 'new', type?: LmsQuestionType) {
  await saveChoice()
  await flushRule()
  if (id === 'new') newType.value = type ?? (props.topic.games.find(g => g.id === gameId)?.questions[0]?.type as LmsQuestionType) ?? 'SINGLE_CHOICE'
  sel.value = { kind: 'question', gameId, id }
}
const isChoice = computed(() => {
  const type = question.value?.type ?? (sel.value.kind === 'question' && sel.value.id === 'new' ? newType.value : null)
  return type === 'SINGLE_CHOICE' || type === 'MCQ'
})

// ---- a choice question, on the tiles ----
interface Tile { key: string, text: string, imageRef: string | null }
const KEYS = ['A', 'B', 'C', 'D']
const choice = reactive({
  type: 'SINGLE_CHOICE' as 'SINGLE_CHOICE' | 'MCQ',
  prompt: '',
  imageRef: null as string | null,
  options: KEYS.map(key => ({ key, text: '', imageRef: null })) as Tile[],
  correct: ['A'] as string[],
  explanation: '',
  points: 1
})
let loaded = ''
function loadChoice() {
  const q = question.value
  if (q && (q.type === 'SINGLE_CHOICE' || q.type === 'MCQ')) {
    const opts = q.config?.options ?? []
    Object.assign(choice, {
      type: q.type,
      prompt: q.prompt,
      imageRef: q.imageRef ?? null,
      options: KEYS.map((key, i) => ({ key, text: String(opts[i]?.text ?? ''), imageRef: opts[i]?.imageRef ?? null })),
      correct: Array.isArray(q.acceptedAnswers) && q.acceptedAnswers.length ? (q.acceptedAnswers as string[]).map(k => String(k).toUpperCase()) : ['A'],
      explanation: q.explanation ?? '',
      points: q.points ?? 1
    })
  } else {
    Object.assign(choice, { type: newType.value === 'MCQ' ? 'MCQ' : 'SINGLE_CHOICE', prompt: '', imageRef: null, options: KEYS.map(key => ({ key, text: '', imageRef: null })), correct: ['A'], explanation: '', points: 1 })
  }
  loaded = JSON.stringify(payload())
}
watch([question, () => sel.value, newType], loadChoice, { immediate: true })
function toggleCorrect(key: string) {
  if (choice.type === 'SINGLE_CHOICE') choice.correct = [key]
  else if (choice.correct.includes(key)) {
    if (choice.correct.length > 1) choice.correct = choice.correct.filter(k => k !== key)
  } else choice.correct = [...choice.correct, key]
}
watch(() => choice.type, (type) => {
  if (type === 'SINGLE_CHOICE' && choice.correct.length > 1) choice.correct = [choice.correct[0]!]
})
function payload() {
  const filled = choice.options.filter(o => o.text.trim() || o.imageRef)
  const keys = filled.map(o => o.key)
  const accepted = choice.correct.filter(k => keys.includes(k))
  return {
    type: choice.type,
    prompt: choice.prompt.trim(),
    imageRef: choice.imageRef,
    config: { options: filled.map(o => ({ key: o.key, text: o.text.trim(), ...(o.imageRef ? { imageRef: o.imageRef } : {}) })) },
    acceptedAnswers: accepted.length ? accepted : keys.slice(0, 1),
    explanation: choice.explanation.trim() || null,
    points: choice.points
  }
}
const choiceReady = computed(() => !!choice.prompt.trim() && choice.options.filter(o => o.text.trim() || o.imageRef).length >= 2)
/** An existing question saves itself when left or changed; a new one is added with its button. */
async function saveChoice() {
  if (!isChoice.value || !question.value || !choiceReady.value) return
  const body = payload()
  if (JSON.stringify(body) === loaded) return
  loaded = JSON.stringify(body)
  const ok = await run(() => $fetch(`/api/teacher/grammar/questions/${question.value!.id}`, { method: 'PATCH', body }))
  if (ok !== undefined) emit('refresh')
}
watch(() => [choice.imageRef, choice.options.map(o => o.imageRef).join('|'), choice.correct.join(), choice.type], () => {
  if (question.value) saveChoice()
})
const adding = ref(false)
async function addChoice() {
  if (!game.value) return
  if (!choiceReady.value) {
    toast.add({ title: t('studio.needQuestionAndOptions'), color: 'warning' })
    return
  }
  adding.value = true
  const made = await run(() => $fetch<{ id: string }>(`/api/teacher/grammar/games/${game.value!.id}/questions`, { method: 'POST', body: payload() }))
  adding.value = false
  if (!made) return
  emit('refresh')
  loadChoice()
}
function onEditorSaved() {
  emit('refresh')
  saveState.value = 'saved'
}

// ---- games ----
const addingGame = ref(false)
async function addGame(title: string, type: LmsQuestionType) {
  addingGame.value = true
  const g = await run(() => $fetch<{ id: string }>(`/api/teacher/grammar/${props.topic.id}/games`, { method: 'POST', body: { title } }))
  addingGame.value = false
  if (!g) return
  emit('refresh')
  newType.value = type
  sel.value = { kind: 'question', gameId: g.id, id: 'new' }
}
const gameKinds = computed(() => [GRAMMAR_GAME_KINDS.map(k => ({ label: k.title, icon: k.icon, onSelect: () => addGame(k.title, k.type) }))])
async function renameGame(g: EditableGame, next: string) {
  const clean = next.trim()
  if (!clean || clean === g.title) return
  const ok = await run(() => $fetch(`/api/teacher/grammar/games/${g.id}`, { method: 'PATCH', body: { title: clean } }))
  if (ok !== undefined) emit('refresh')
}
async function removeGame(g: EditableGame) {
  if (!await confirm({ title: t('grammar.deleteGame'), description: g.title, confirmLabel: t('grammar.deleteGame'), color: 'error' })) return
  const ok = await run(() => $fetch(`/api/teacher/grammar/games/${g.id}`, { method: 'DELETE' }))
  if (ok !== undefined) emit('refresh')
}
async function removeQuestion(q: LmsQuestionDto) {
  if (!await confirm({ title: t('authoring.grammar.deleteQuestion'), description: q.prompt || t(`lmsq.${q.type}.label`), confirmLabel: t('authoring.grammar.deleteQuestion'), color: 'error' })) return
  const ok = await run(() => $fetch(`/api/teacher/grammar/questions/${q.id}`, { method: 'DELETE' }))
  if (ok !== undefined) emit('refresh')
}

// ---- the AI ----
const aiNotes = ref('')
const aiBusy = ref(false)
async function aiGames() {
  aiBusy.value = true
  await flushRule()
  try {
    const r = await $fetch<{ games: number }>(`/api/teacher/grammar/${props.topic.id}/ai-games`, { method: 'POST', body: { notes: aiNotes.value } })
    toast.add({ title: t('authoring.grammar.aiAdded', { n: r.games }, r.games), color: 'success', icon: 'i-lucide-sparkles' })
    aiNotes.value = ''
    emit('refresh')
  } catch (e) {
    toast.add({ title: t('authoring.grammar.aiFailed'), description: errorMessage(e), color: 'error' })
  } finally {
    aiBusy.value = false
  }
}
const levelItems = GRAMMAR_LEVELS.map(l => ({ label: l, value: l as string }))
const typeItems = computed(() => GRAMMAR_QUESTION_TYPES.map(tp => ({ label: t(`lmsq.${tp}.label`), value: tp })))
</script>

<template>
  <AuthoringStudioShell
    v-model:title="title"
    v-model:view="view"
    v-model:panel="panel"
    kind="GRAMMAR"
    :visibility="visibility"
    :theme="theme"
    :background-url="topic.backgroundUrl"
    :save-state="saveState"
    back="/teacher/library?kind=GRAMMAR"
    :preview-to="`/grammar/${topic.slug}`"
    :badge="islandBadge"
    :title-placeholder="t('authoring.grammar.titlePlaceholder')"
    :extra-menu="extraMenu"
    @save-title="saveTitle"
    @settings="openSettings"
    @assign="assignOpen = true"
    @theme="pickTheme"
    @remove="removeTopic"
  >
    <template #actions>
      <UButton
        :label="t('vocabLive.liveGame')"
        icon="i-lucide-radio"
        color="neutral"
        variant="outline"
        size="sm"
        class="hidden sm:inline-flex"
        :disabled="!questionCount"
        data-testid="open-live-modal"
        @click="liveOpen = true"
      />
    </template>
    <template #rail>
      <div class="flex-1 overflow-y-auto p-2.5 flex lg:flex-col gap-2">
        <button
          type="button"
          class="shrink-0 w-44 lg:w-full rounded-lg ring-2 bg-default p-2 flex items-start gap-2 text-start cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          :class="sel.kind === 'rule' ? 'ring-primary' : 'ring-default hover:ring-accented'"
          :aria-current="sel.kind === 'rule' ? 'true' : undefined"
          data-testid="grammar-rule-slide"
          @click="selectRule"
        >
          <UIcon
            name="i-lucide-book-open"
            class="size-4 text-primary mt-0.5 shrink-0"
          />
          <span class="min-w-0">
            <span class="block text-xs font-extrabold text-highlighted">{{ t('grammar.tabRule') }}</span>
            <span class="block text-[11px] text-muted truncate">{{ rule.summary || t('authoring.grammar.ruleHint') }}</span>
          </span>
        </button>

        <section
          v-for="g in topic.games"
          :key="g.id"
          class="shrink-0 w-44 lg:w-full flex flex-col gap-1.5"
          :aria-label="g.title"
        >
          <h3 class="flex items-center gap-1.5 px-1 pt-2 text-[11px] font-bold text-muted">
            <UIcon
              :name="grammarGameIcon(g.questions[0]?.type)"
              class="size-3.5 shrink-0"
            />
            <span class="truncate flex-1">{{ g.title }}</span>
            <span class="tabular-nums">{{ g.questions.length }}</span>
          </h3>
          <ol class="flex flex-col gap-1.5">
            <li
              v-for="(q, qi) in g.questions"
              :key="q.id"
              class="group relative"
            >
              <button
                type="button"
                class="w-full rounded-lg ring-2 bg-default p-2 text-start cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                :class="sel.kind === 'question' && sel.id === q.id ? 'ring-primary' : 'ring-default hover:ring-accented'"
                :aria-current="sel.kind === 'question' && sel.id === q.id ? 'true' : undefined"
                @click="selectQuestion(g.id, q.id)"
              >
                <span class="block text-[10px] font-bold text-muted pe-6 truncate">{{ qi + 1 }} · {{ t(`lmsq.${q.type}.label`) }}</span>
                <span class="block text-xs font-bold text-highlighted line-clamp-2">{{ q.prompt || q.context || '–' }}</span>
              </button>
              <button
                type="button"
                class="absolute top-1 end-1 grid place-items-center size-6 rounded-md bg-default text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-error transition-opacity cursor-pointer"
                :aria-label="t('authoring.grammar.deleteQuestion')"
                @click="removeQuestion(q)"
              >
                <UIcon
                  name="i-lucide-trash-2"
                  class="size-3.5"
                />
              </button>
            </li>
            <li v-if="sel.kind === 'question' && sel.gameId === g.id && sel.id === 'new'">
              <div class="rounded-lg border-2 border-dashed border-primary bg-primary/5 p-2">
                <p class="text-[10px] font-bold text-primary">
                  {{ g.questions.length + 1 }} · {{ t('studio.newSlide') }}
                </p>
                <p class="text-xs font-bold text-highlighted truncate">
                  {{ (isChoice && choice.prompt) || t(`lmsq.${newType}.label`) }}
                </p>
              </div>
            </li>
            <li v-else>
              <button
                type="button"
                class="w-full rounded-lg px-2 py-1.5 text-[11px] font-bold text-muted hover:text-primary hover:bg-primary/5 flex items-center gap-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
                @click="selectQuestion(g.id, 'new')"
              >
                <UIcon
                  name="i-lucide-plus"
                  class="size-3.5"
                />{{ t('grammar.addQuestion') }}
              </button>
            </li>
          </ol>
        </section>
      </div>
      <div class="p-2.5 border-t border-default bg-default flex lg:flex-col gap-2">
        <UDropdownMenu
          :items="gameKinds"
          :content="{ side: 'top', align: 'start' }"
        >
          <UButton
            :label="t('grammar.addGame')"
            icon="i-lucide-plus"
            block
            size="sm"
            :loading="addingGame"
            data-testid="grammar-add-game"
          />
        </UDropdownMenu>
        <UButton
          :label="t('studio.aiCreate')"
          icon="i-lucide-sparkles"
          color="neutral"
          variant="outline"
          block
          size="sm"
          @click="panel = 'ai'"
        />
      </div>
    </template>

    <template #canvas>
      <!-- The rule -->
      <div
        v-if="sel.kind === 'rule'"
        class="w-full max-w-5xl flex flex-col gap-4"
      >
        <UAlert
          v-if="topic.status === 'REJECTED' && topic.reviewNote"
          color="error"
          variant="solid"
          icon="i-lucide-message-square-warning"
          :title="t('grammar.adminFeedback')"
          :description="topic.reviewNote"
        />
        <div class="rounded-lg bg-white text-slate-900 shadow-lg px-4 py-3">
          <label
            for="rule-summary"
            class="sr-only"
          >{{ t('grammar.summary') }}</label>
          <input
            id="rule-summary"
            v-model="rule.summary"
            :maxlength="DESCRIPTION_MAX"
            :placeholder="t('grammar.summaryPlaceholder')"
            class="w-full bg-transparent text-center text-lg sm:text-xl font-black text-slate-900 placeholder:text-slate-400 focus:outline-none"
          >
        </div>
        <div class="rounded-lg bg-default text-default shadow-xl ring-1 ring-default p-4 sm:p-5 flex flex-col gap-5">
          <section class="flex flex-col gap-2">
            <h2 class="text-sm font-extrabold text-highlighted">
              {{ t('grammar.ruleHeading') }}
            </h2>
            <BuilderRichEditor
              v-model="rule.explanation"
              toolbar="full"
              min-height="min-h-56"
              :placeholder="t('grammar.rulePlaceholder')"
            />
          </section>
          <section class="flex flex-col gap-2">
            <h2 class="text-sm font-extrabold text-highlighted">
              {{ t('grammar.mistakesHeading') }}
            </h2>
            <BuilderRichEditor
              v-model="rule.mistakes"
              toolbar="basic"
              min-height="min-h-28"
              :placeholder="t('grammar.mistakesPlaceholder')"
            />
          </section>
        </div>
      </div>

      <!-- A choice question, on the tiles -->
      <form
        v-else-if="isChoice && game"
        class="w-full max-w-5xl flex flex-col gap-4"
        @submit.prevent="question ? saveChoice() : addChoice()"
      >
        <div class="rounded-lg bg-white text-slate-900 shadow-lg px-4 py-3.5">
          <label
            for="choice-prompt"
            class="sr-only"
          >{{ t('authoring.grammar.question') }}</label>
          <input
            id="choice-prompt"
            v-model="choice.prompt"
            maxlength="2000"
            :placeholder="t('studio.startTypingQuestion')"
            class="w-full bg-transparent text-center text-lg sm:text-2xl font-black text-slate-900 placeholder:text-slate-400 focus:outline-none"
            data-testid="choice-prompt"
            @blur="saveChoice"
          >
        </div>
        <div class="mx-auto w-full max-w-sm rounded-lg bg-white/90 shadow-lg p-2 text-slate-900">
          <AuthoringImageSlot
            v-model="choice.imageRef"
            :label="t('authoring.grammar.questionPicture')"
            :suggest="choice.prompt"
            hide-label
          />
        </div>
        <div class="grid sm:grid-cols-2 gap-3">
          <div
            v-for="(opt, idx) in choice.options"
            :key="opt.key"
            class="rounded-lg bg-white text-slate-900 shadow-md p-2 flex items-center gap-2.5 focus-within:ring-3 focus-within:ring-white/60"
          >
            <span
              class="grid place-items-center w-10 h-12 rounded-md shrink-0"
              :class="KAHOOT_TILES[idx]!.bg"
            >
              <GameTileShape
                :index="idx"
                class="size-5"
              />
            </span>
            <label
              :for="`opt-${opt.key}`"
              class="sr-only"
            >{{ t('studio.addAnswerN', { n: idx + 1 }) }}</label>
            <input
              :id="`opt-${opt.key}`"
              v-model="opt.text"
              maxlength="300"
              :placeholder="idx < 2 ? t('studio.addAnswerN', { n: idx + 1 }) : t('authoring.grammar.optional', { n: idx + 1 })"
              class="flex-1 min-w-0 bg-transparent text-sm sm:text-base font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none"
              @blur="saveChoice"
            >
            <AuthoringImageSlot
              v-model="opt.imageRef"
              :label="t('authoring.grammar.answerPicture', { n: idx + 1 })"
              :suggest="opt.text || choice.prompt"
              shape="square"
              compact
            />
            <button
              type="button"
              role="checkbox"
              :aria-checked="choice.correct.includes(opt.key)"
              class="size-8 rounded-full border-2 grid place-items-center transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              :class="choice.correct.includes(opt.key) ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300 text-transparent hover:border-emerald-500 hover:text-emerald-500'"
              :aria-label="t('studio.markCorrect')"
              @click="toggleCorrect(opt.key)"
            >
              <UIcon
                name="i-lucide-check"
                class="size-4"
              />
            </button>
          </div>
        </div>
        <div
          v-if="!question"
          class="flex justify-center pt-1"
        >
          <UButton
            type="submit"
            :label="t('grammar.addQuestion')"
            icon="i-lucide-plus"
            size="lg"
            color="neutral"
            class="bg-slate-900 text-white hover:bg-slate-800 px-8 font-extrabold shadow-lg"
            :loading="adding"
            :disabled="!choiceReady"
            data-testid="choice-add"
          />
        </div>
      </form>

      <!-- Any other kind, in the question editor -->
      <div
        v-else-if="game"
        class="w-full max-w-5xl rounded-lg bg-default text-default p-4 sm:p-6 shadow-xl ring-1 ring-default"
      >
        <LmsQuestionEditor
          :key="question?.id ?? `new-${game.id}-${newType}`"
          :exercise-id="game.id"
          :question="question"
          :initial-type="newType"
          :allowed-types="GRAMMAR_QUESTION_TYPES"
          :create-url="`/api/teacher/grammar/games/${game.id}/questions`"
          :update-url="question ? `/api/teacher/grammar/questions/${question.id}` : undefined"
          @saved="onEditorSaved"
          @close="sel = { kind: 'question', gameId: game.id, id: game.questions[0]?.id ?? 'new' }"
        />
      </div>
    </template>

    <template #ai>
      <p class="text-sm text-toned">
        {{ topic.games.length ? t('authoring.grammar.aiMore') : t('authoring.grammar.aiFirst') }}
      </p>
      <form
        class="flex flex-col gap-3"
        @submit.prevent="aiGames"
      >
        <UFormField :label="t('authoring.grammar.aiNotes')">
          <UTextarea
            v-model="aiNotes"
            :rows="3"
            autoresize
            :maxlength="1000"
            :placeholder="t('authoring.grammar.aiNotesPlaceholder')"
            class="w-full"
          />
        </UFormField>
        <UButton
          type="submit"
          icon="i-lucide-sparkles"
          :label="t('authoring.grammar.aiWrite')"
          :loading="aiBusy"
          block
          data-testid="grammar-ai-games"
        />
      </form>
    </template>

    <template #properties>
      <template v-if="sel.kind === 'rule'">
        <UFormField :label="t('authoring.level')">
          <USelect
            :model-value="topic.level"
            :items="levelItems"
            class="w-full"
            @update:model-value="patchTopic({ level: $event })"
          />
        </UFormField>
        <div class="flex flex-col gap-2">
          <p class="text-xs font-bold text-muted">
            {{ t('authoring.visibility') }}
          </p>
          <AuthoringVisibilityChoice
            :model-value="visibility"
            compact
            @update:model-value="setVisibility"
          />
        </div>
        <div class="rounded-lg ring-1 ring-default p-3 flex flex-col gap-2">
          <p class="text-sm font-extrabold text-highlighted flex items-center gap-1.5">
            <UIcon
              name="i-lucide-star"
              class="size-4 text-amber-500"
            />{{ t('authoring.grammar.island') }}
          </p>
          <p class="text-xs text-muted">
            {{ featured ? t('authoring.grammar.islandOn') : topic.status === 'PENDING' ? t('authoring.grammar.islandWaiting') : t('authoring.grammar.islandText') }}
          </p>
          <UButton
            v-if="topic.status !== 'PUBLISHED' && topic.status !== 'PENDING'"
            :label="isAdmin ? t('authoring.grammar.feature') : t('authoring.grammar.suggest')"
            size="sm"
            variant="soft"
            :loading="suggesting"
            data-testid="grammar-submit-topic"
            @click="suggest"
          />
          <UFormField
            v-if="isAdmin"
            :label="t('grammar.islandOrder')"
          >
            <UInputNumber
              :model-value="topic.position"
              :min="0"
              :max="1000"
              class="w-full"
              @update:model-value="patchTopic({ position: $event })"
            />
          </UFormField>
        </div>
      </template>
      <template v-else-if="game">
        <UFormField :label="t('authoring.grammar.gameName')">
          <UInput
            :key="game.id"
            :model-value="game.title"
            :maxlength="120"
            class="w-full"
            @blur="renameGame(game, ($event.target as HTMLInputElement).value)"
          />
        </UFormField>
        <UFormField
          v-if="!question"
          :label="t('qe.type')"
        >
          <USelect
            v-model="newType"
            :items="typeItems"
            class="w-full"
          />
        </UFormField>
        <template v-if="isChoice">
          <UFormField :label="t('studio.answerOptions')">
            <USelect
              v-model="choice.type"
              :items="[{ label: t('studio.singleSelect'), value: 'SINGLE_CHOICE' }, { label: t('studio.multiSelect'), value: 'MCQ' }]"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('qe.points')">
            <UInputNumber
              v-model="choice.points"
              :min="1"
              :max="10"
              class="w-full"
              @blur="saveChoice"
            />
          </UFormField>
          <UFormField :label="t('qe.explanation')">
            <UTextarea
              v-model="choice.explanation"
              :rows="3"
              autoresize
              class="w-full"
              @blur="saveChoice"
            />
          </UFormField>
        </template>
        <div class="mt-auto pt-3 border-t border-default flex flex-col gap-2">
          <UButton
            v-if="question"
            :label="t('authoring.grammar.deleteQuestion')"
            icon="i-lucide-trash-2"
            color="error"
            variant="soft"
            size="sm"
            block
            @click="removeQuestion(question)"
          />
          <UButton
            :label="t('grammar.deleteGame')"
            icon="i-lucide-trash-2"
            color="error"
            variant="ghost"
            size="sm"
            block
            @click="removeGame(game)"
          />
        </div>
      </template>
    </template>

    <template #results>
      <div class="p-4 sm:p-6 flex flex-col gap-8">
        <AuthoringHomeworkList
          :id="topic.id"
          ref="homework"
          kind="GRAMMAR"
          @assign="assignOpen = true"
        />
      </div>
    </template>
  </AuthoringStudioShell>

  <AuthoringSettingsModal
    v-model:open="settingsOpen"
    v-model:tab="settingsTab"
    kind="GRAMMAR"
    :value="settings"
    :saving="settingsSaving"
    level-required
    :sharing-note="featured ? t('authoring.grammar.makePrivateText') : null"
    @save="saveSettings"
  />
  <AuthoringAssignModal
    :id="topic.id"
    v-model:open="assignOpen"
    kind="GRAMMAR"
    :title="topic.title"
    :blocked="tooFew"
    @assigned="homework?.refresh()"
  />
  <VocabLiveHostModal
    v-model:open="liveOpen"
    :grammar-topic-id="topic.id"
    :deck-title="topic.title"
    :card-count="questionCount"
    :type-counts="typeCounts"
  />
</template>
