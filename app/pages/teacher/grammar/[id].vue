<script setup lang="ts">
import type { LmsQuestionDto, LmsQuestionType } from '#shared/utils/lms'
import type { GrammarLevel, GrammarStatus } from '#shared/utils/grammar'

definePageMeta({ middleware: 'teacher', layout: 'teacher' })

const { t } = useI18n()
const toast = useToast()
const route = useRoute()
const { confirm } = useDialogs()
const { isAdmin } = useMe()

const id = computed(() => String(route.params.id ?? ''))

interface EditableGame {
  id: string
  title: string
  position: number
  questions: LmsQuestionDto[]
}

interface EditableTopic {
  id: string
  slug: string
  level: GrammarLevel
  title: string
  summary: string | null
  explanation: string | null
  mistakes: string | null
  position: number
  status: GrammarStatus
  reviewNote: string | null
  author: string | null
  games: EditableGame[]
}

const { data: topic, refresh, error } = await useFetch<EditableTopic>(() => `/api/teacher/grammar/${id.value}`)
if (error.value) throw createError({ statusCode: 404, message: t('grammar.notFound'), fatal: true })

useSeoMeta({ title: () => topic.value?.title ?? t('grammar.teacherTitle'), robots: 'noindex' })

const editorTab = ref<'rule' | 'games'>('rule')
const gamesView = ref<'studio' | 'list'>('studio')
const tabItems = computed(() => [
  { label: t('grammar.tabRule'), value: 'rule', icon: 'i-lucide-book-open' },
  { label: `${t('grammar.tabGames')} (${topic.value?.games.length ?? 0})`, value: 'games', icon: 'i-lucide-gamepad-2' }
])

const levelItems = GRAMMAR_LEVELS.map(l => ({ label: l, value: l as string }))

const form = reactive({
  title: '',
  level: 'B1' as GrammarLevel,
  summary: '',
  position: 100,
  explanation: '',
  mistakes: ''
})

watch(topic, (tp) => {
  if (!tp) return
  Object.assign(form, {
    title: tp.title,
    level: tp.level,
    summary: tp.summary ?? '',
    position: tp.position ?? 100,
    explanation: tp.explanation ?? '',
    mistakes: tp.mistakes ?? ''
  })
}, { immediate: true })

const saving = ref(false)
async function saveDetails() {
  if (!form.title.trim()) return
  saving.value = true
  try {
    const updated = await $fetch<EditableTopic>(`/api/teacher/grammar/${id.value}`, {
      method: 'PATCH',
      body: {
        title: form.title,
        level: form.level,
        summary: form.summary,
        position: form.position,
        explanation: form.explanation,
        mistakes: form.mistakes
      }
    })
    topic.value = updated
    toast.add({ title: t('grammar.saved'), color: 'success', icon: 'i-lucide-check' })
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

const submitting = ref(false)
async function submitTopic() {
  submitting.value = true
  try {
    // Save pending rule edits before submitting
    await $fetch(`/api/teacher/grammar/${id.value}`, {
      method: 'PATCH',
      body: {
        title: form.title,
        level: form.level,
        summary: form.summary,
        position: form.position,
        explanation: form.explanation,
        mistakes: form.mistakes
      }
    })
    const updated = await $fetch<EditableTopic>(`/api/teacher/grammar/${id.value}/submit`, { method: 'POST' })
    topic.value = updated
    toast.add({
      title: updated.status === 'PUBLISHED' ? t('grammar.publishedToast') : t('grammar.submittedToast'),
      color: 'success',
      icon: 'i-lucide-check'
    })
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    submitting.value = false
  }
}

async function removeTopic() {
  if (!await confirm({ title: t('grammar.deleteTopic'), description: t('grammar.deleteTopicConfirm'), confirmLabel: t('grammar.deleteTopic'), color: 'error' })) return
  try {
    await $fetch(`/api/teacher/grammar/${id.value}`, { method: 'DELETE' })
    await navigateTo('/teacher/grammar')
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  }
}

const downloadingPdf = ref(false)
async function previewPdf() {
  if (!topic.value) return
  downloadingPdf.value = true
  try {
    const ws = await $fetch<GrammarWorksheetData>(`/api/grammar/${encodeURIComponent(topic.value.slug)}/worksheet`)
    await downloadGrammarWorksheetPdf(ws)
  } catch (e) {
    toast.add({ title: t('grammar.pdfFailed'), description: errorMessage(e), color: 'error' })
  } finally {
    downloadingPdf.value = false
  }
}

// ----- Games management -----
const addingGame = ref(false)
const customGameTitle = ref('')

async function addGame(title: string, initialType?: LmsQuestionType) {
  const clean = title.trim()
  if (!clean || addingGame.value) return
  addingGame.value = true
  try {
    const created = await $fetch<{ id: string }>(`/api/teacher/grammar/${id.value}/games`, {
      method: 'POST',
      body: { title: clean }
    })
    customGameTitle.value = ''
    await refresh()
    if (initialType) {
      openQuestionEditor(created.id, null, initialType)
    }
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    addingGame.value = false
  }
}

async function renameGame(g: EditableGame, nextTitle: string) {
  const clean = nextTitle.trim()
  if (!clean || clean === g.title) return
  try {
    await $fetch(`/api/teacher/grammar/games/${g.id}`, { method: 'PATCH', body: { title: clean } })
    g.title = clean
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  }
}

async function removeGame(g: EditableGame) {
  if (!await confirm({ title: t('grammar.deleteGame'), description: g.title, confirmLabel: t('grammar.deleteGame'), color: 'error' })) return
  try {
    await $fetch(`/api/teacher/grammar/games/${g.id}`, { method: 'DELETE' })
    await refresh()
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  }
}

// ----- Question editor modal -----
const qModalOpen = ref(false)
const editingGameId = ref<string>('')
const editingQuestion = ref<LmsQuestionDto | null>(null)
const editingInitialType = ref<LmsQuestionType>('SINGLE_CHOICE')

function openQuestionEditor(gameId: string, q: LmsQuestionDto | null, defaultType?: LmsQuestionType) {
  editingGameId.value = gameId
  editingQuestion.value = q
  editingInitialType.value = q?.type ?? defaultType ?? 'SINGLE_CHOICE'
  qModalOpen.value = true
}

async function onQuestionSaved() {
  qModalOpen.value = false
  await refresh()
}

async function removeQuestion(q: LmsQuestionDto) {
  try {
    await $fetch(`/api/teacher/grammar/questions/${q.id}`, { method: 'DELETE' })
    await refresh()
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  }
}

function statusColor(s: GrammarStatus) {
  if (s === 'PUBLISHED') return 'success'
  if (s === 'PENDING') return 'warning'
  if (s === 'REJECTED') return 'error'
  return 'neutral'
}
</script>

<template>
  <AppPage
    v-if="topic"
    :title="topic.title"
    icon="i-lucide-compass"
    back="/teacher/grammar"
    wide
  >
    <template #actions>
      <UBadge
        :label="t(`grammar.status.${topic.status}`)"
        :color="statusColor(topic.status)"
        variant="subtle"
      />
      <UButton
        :label="t('grammar.preview')"
        icon="i-lucide-eye"
        color="neutral"
        variant="outline"
        size="sm"
        :to="`/grammar/${topic.slug}`"
      />
      <UButton
        :label="t('grammar.downloadPdf')"
        icon="i-lucide-file-down"
        color="neutral"
        variant="outline"
        size="sm"
        :loading="downloadingPdf"
        @click="previewPdf"
      />
      <UButton
        :label="isAdmin ? t('grammar.publishNow') : t('grammar.submitForReview')"
        icon="i-lucide-send"
        color="primary"
        size="sm"
        :loading="submitting"
        data-testid="grammar-submit-topic"
        @click="submitTopic"
      />
      <UButton
        icon="i-lucide-trash-2"
        color="error"
        variant="ghost"
        size="sm"
        :aria-label="t('grammar.deleteTopic')"
        @click="removeTopic"
      />
    </template>

    <div class="flex flex-col gap-5">
      <UAlert
        v-if="topic.status === 'REJECTED' && topic.reviewNote"
        color="error"
        variant="soft"
        icon="i-lucide-message-square-warning"
        :title="t('grammar.adminFeedback')"
        :description="topic.reviewNote"
      />
      <UAlert
        v-else-if="topic.status === 'PUBLISHED' && !isAdmin"
        color="info"
        variant="soft"
        icon="i-lucide-info"
        :title="t('grammar.editResubmitHint')"
      />

      <UTabs
        v-model="editorTab"
        :items="tabItems"
        :content="false"
        size="sm"
        class="w-full sm:w-fit"
      />

      <!-- RULE & DETAILS TAB -->
      <form
        v-if="editorTab === 'rule'"
        class="flex flex-col gap-5"
        @submit.prevent="saveDetails"
      >
        <UCard>
          <div class="grid sm:grid-cols-6 gap-4">
            <UFormField
              :label="t('grammar.topicTitle')"
              required
              class="sm:col-span-3"
            >
              <UInput
                v-model="form.title"
                class="w-full"
              />
            </UFormField>
            <UFormField
              :label="t('grammar.level')"
              required
              class="sm:col-span-1"
            >
              <USelect
                v-model="form.level"
                :items="levelItems"
                class="w-full"
              />
            </UFormField>
            <UFormField
              :label="t('grammar.islandOrder')"
              class="sm:col-span-2"
            >
              <UInputNumber
                v-model="form.position"
                :min="0"
                :max="1000"
                class="w-full"
              />
            </UFormField>
            <UFormField
              :label="t('grammar.summary')"
              class="sm:col-span-6"
            >
              <UInput
                v-model="form.summary"
                :placeholder="t('grammar.summaryPlaceholder')"
                class="w-full"
              />
            </UFormField>
          </div>
        </UCard>

        <UCard>
          <template #header>
            <h2 class="font-extrabold text-base text-highlighted">
              {{ t('grammar.ruleHeading') }}
            </h2>
          </template>
          <BuilderRichEditor
            v-model="form.explanation"
            toolbar="full"
            min-height="min-h-64"
            :placeholder="t('grammar.rulePlaceholder')"
          />
        </UCard>

        <UCard>
          <template #header>
            <h2 class="font-extrabold text-base text-highlighted">
              {{ t('grammar.mistakesHeading') }}
            </h2>
          </template>
          <BuilderRichEditor
            v-model="form.mistakes"
            toolbar="basic"
            min-height="min-h-36"
            :placeholder="t('grammar.mistakesPlaceholder')"
          />
        </UCard>

        <div class="flex justify-end">
          <UButton
            type="submit"
            :label="t('common.save')"
            icon="i-lucide-save"
            size="lg"
            :loading="saving"
            :disabled="!form.title.trim()"
          />
        </div>
      </form>

      <!-- GAMES & QUESTIONS TAB -->
      <div
        v-else
        class="flex flex-col gap-4"
      >
        <div class="flex justify-end">
          <div class="inline-flex rounded-lg border border-default p-0.5 bg-elevated/40">
            <UButton
              :label="t('studio.tabStudio')"
              icon="i-lucide-layout-panel-left"
              size="xs"
              :color="gamesView === 'studio' ? 'primary' : 'neutral'"
              :variant="gamesView === 'studio' ? 'solid' : 'ghost'"
              @click="gamesView = 'studio'"
            />
            <UButton
              :label="t('studio.tabList')"
              icon="i-lucide-list"
              size="xs"
              :color="gamesView === 'list' ? 'primary' : 'neutral'"
              :variant="gamesView === 'list' ? 'solid' : 'ghost'"
              @click="gamesView = 'list'"
            />
          </div>
        </div>

        <GrammarKahootQuestionStudio
          v-if="gamesView === 'studio'"
          :topic-id="topic.id"
          :games="topic.games"
          @refresh="refresh()"
        />

        <template v-else>
          <!-- Quick-add preset games -->
          <UCard>
            <div class="flex flex-col gap-3">
              <p class="text-sm font-bold text-highlighted">
                {{ t('grammar.addGamePresets') }}
              </p>
              <div class="flex flex-wrap gap-2">
                <UButton
                  v-for="k in GRAMMAR_GAME_KINDS"
                  :key="k.id"
                  :label="k.title"
                  :icon="k.icon"
                  color="primary"
                  variant="soft"
                  size="sm"
                  :loading="addingGame"
                  @click="addGame(k.title, k.type)"
                />
              </div>
              <form
                class="flex gap-2 pt-2 border-t border-default"
                @submit.prevent="addGame(customGameTitle)"
              >
                <UInput
                  v-model="customGameTitle"
                  :placeholder="t('grammar.customGamePlaceholder')"
                  class="flex-1"
                />
                <UButton
                  type="submit"
                  :label="t('grammar.addGame')"
                  icon="i-lucide-plus"
                  color="neutral"
                  variant="outline"
                  :disabled="!customGameTitle.trim()"
                  :loading="addingGame"
                />
              </form>
            </div>
          </UCard>

          <UEmpty
            v-if="!topic.games.length"
            icon="i-lucide-gamepad-2"
            :title="t('grammar.noGamesTitle')"
            :description="t('grammar.noGamesDesc')"
          />

          <!-- Game cards -->
          <UCard
            v-for="(g, gIdx) in topic.games"
            :key="g.id"
          >
            <template #header>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2 flex-1 min-w-0">
                  <span class="grid place-items-center size-8 rounded-lg bg-primary/10 text-primary shrink-0">
                    <UIcon
                      :name="grammarGameIcon(g.questions[0]?.type)"
                      class="size-4"
                    />
                  </span>
                  <UInput
                    :model-value="g.title"
                    variant="ghost"
                    class="font-extrabold flex-1 max-w-sm"
                    @blur="renameGame(g, ($event.target as HTMLInputElement).value)"
                  />
                  <UBadge
                    :label="`${g.questions.length} Q`"
                    color="neutral"
                    variant="subtle"
                    size="sm"
                  />
                </div>

                <div class="flex items-center gap-1.5">
                  <UButton
                    :label="t('grammar.addQuestion')"
                    icon="i-lucide-plus"
                    color="primary"
                    variant="soft"
                    size="xs"
                    @click="openQuestionEditor(g.id, null, (g.questions[0]?.type as LmsQuestionType) || 'SINGLE_CHOICE')"
                  />
                  <UButton
                    icon="i-lucide-trash-2"
                    color="error"
                    variant="ghost"
                    size="xs"
                    :aria-label="t('grammar.deleteGame')"
                    @click="removeGame(g)"
                  />
                </div>
              </div>
            </template>

            <div
              v-if="g.questions.length"
              class="divide-y divide-default"
            >
              <div
                v-for="(q, qIdx) in g.questions"
                :key="q.id"
                class="py-2.5 flex items-center justify-between gap-3"
              >
                <div class="min-w-0 flex items-center gap-2.5">
                  <span class="font-mono text-xs text-muted w-6 shrink-0">{{ gIdx + 1 }}.{{ qIdx + 1 }}</span>
                  <UBadge
                    :label="t(`lmsq.${q.type}.label`)"
                    color="neutral"
                    variant="outline"
                    size="xs"
                    class="shrink-0"
                  />
                  <p class="text-sm text-highlighted truncate">
                    {{ q.prompt || q.context || '—' }}
                  </p>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <UButton
                    icon="i-lucide-pencil"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    @click="openQuestionEditor(g.id, q)"
                  />
                  <UButton
                    icon="i-lucide-trash-2"
                    color="error"
                    variant="ghost"
                    size="xs"
                    @click="removeQuestion(q)"
                  />
                </div>
              </div>
            </div>
            <p
              v-else
              class="text-xs text-muted text-center py-4"
            >
              {{ t('grammar.noQuestionsYet') }}
            </p>
          </UCard>
        </template>
      </div>
    </div>

    <!-- Reusable LMS Question Editor Modal -->
    <UModal
      v-model:open="qModalOpen"
      :title="editingQuestion ? t('grammar.editQuestion') : t('grammar.addQuestion')"
      :ui="{ content: 'sm:max-w-3xl' }"
    >
      <template #body>
        <LmsQuestionEditor
          v-if="qModalOpen && editingGameId"
          :key="editingQuestion?.id ?? `new-${editingGameId}-${editingInitialType}`"
          :exercise-id="editingGameId"
          :question="editingQuestion"
          :initial-type="editingInitialType"
          :allowed-types="GRAMMAR_QUESTION_TYPES"
          :create-url="`/api/teacher/grammar/games/${editingGameId}/questions`"
          :update-url="editingQuestion ? `/api/teacher/grammar/questions/${editingQuestion.id}` : undefined"
          @saved="onQuestionSaved"
          @close="qModalOpen = false"
        />
      </template>
    </UModal>
  </AppPage>
</template>
