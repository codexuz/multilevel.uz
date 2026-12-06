<script setup lang="ts">
import type { SpeakingPart } from '~/types/ielts'

/**
 * One candidate's Speaking mock exam: their answers part by part, to listen to, and the teacher's
 * mark (out of 75, with its CEFR level) and note. The name can be corrected here.
 */
definePageMeta({ middleware: 'teacher' })
const { t, locale } = useI18n()
const toast = useToast()
const { confirm } = useDialogs()
const route = useRoute()
const id = String(route.params.id)

interface MockView {
  mock: { id: string, candidateName: string, testTitle: string, testId: string | null, status: 'IN_PROGRESS' | 'DONE', score: number | null, feedback: string | null, createdAt: string, finishedAt: string | null, gradedAt: string | null, shareToken: string | null, shareAi: boolean }
  responses: { partId: string, position: number, audioUrl: string, durationSeconds: number }[]
  speaking: (SpeakingPart & { imageUrl?: string | null })[]
  ai: { id: string, status: 'PENDING' | 'DONE' | 'FAILED', score: number | null, cefrLevel: string | null, error: string | null } | null
  aiEnabled: boolean
  aiLeft: number | null
}
const { data, error, refresh } = await useFetch<MockView>(`/api/teacher/speaking-mocks/${id}`)
const mock = computed(() => data.value?.mock)
const ai = computed(() => data.value?.ai ?? null)
useSeoMeta({ title: () => (mock.value ? `${mock.value.candidateName} · ${t('speakingMock.title')}` : t('speakingMock.title')), robots: 'noindex' })

const turns = computed(() => speakingSteps(data.value?.speaking ?? []).length)
// Answers recorded on this device and not on the server yet: sent from here until they are in.
const { pending: onDevice, busy: sending, flush: sendNow } = useMockOutbox(id, () => refresh())
const missing = computed(() => Math.max(0, turns.value - (data.value?.responses.length ?? 0) - onDevice.value))
const dateFmt = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }))
const when = (iso: string | null | undefined) => (iso ? dateFmt.value.format(new Date(iso)) : '')

// ─── The mark ───
const score = ref<number | null>(null)
const feedback = ref('')
watch(mock, (m) => {
  score.value = m?.score ?? null
  feedback.value = m?.feedback ?? ''
}, { immediate: true })
const dirty = computed(() => !!mock.value && (score.value !== mock.value.score || (feedback.value.trim() || null) !== (mock.value.feedback ?? null)))
const scoreOk = computed(() => score.value === null || (Number.isInteger(score.value) && score.value >= 0 && score.value <= 75))
const saving = ref(false)
async function saveMark() {
  if (!scoreOk.value) return
  saving.value = true
  try {
    await $fetch(`/api/teacher/speaking-mocks/${id}`, { method: 'PATCH', body: { score: score.value, feedback: feedback.value } })
    await refresh()
    toast.add({ title: t('speakingMock.markSaved'), color: 'success' })
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

// ─── The name, corrected ───
const editingName = ref(false)
const nameDraft = ref('')
function editName() {
  nameDraft.value = mock.value?.candidateName ?? ''
  editingName.value = true
}
async function saveName() {
  if (nameDraft.value.trim().length < 2) return
  try {
    await $fetch(`/api/teacher/speaking-mocks/${id}`, { method: 'PATCH', body: { candidateName: nameDraft.value } })
    editingName.value = false
    await refresh()
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  }
}

// ─── The AI examiner's marking: followed while it is written, then offered as a suggestion ───
let aiTimer: ReturnType<typeof setTimeout> | undefined
watch(() => ai.value?.status, (s) => {
  clearTimeout(aiTimer)
  if (s === 'PENDING') aiTimer = setTimeout(() => refresh(), 4000)
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(aiTimer))
const askingAi = ref(false)
async function askAi() {
  askingAi.value = true
  try {
    await $fetch(`/api/teacher/speaking-mocks/${id}/ai`, { method: 'POST', body: { locale: locale.value } })
    await refresh()
  } catch (e) {
    toast.add({ title: t('speakingMock.aiNotStarted'), description: errorMessage(e), color: (e as any)?.statusCode === 429 ? 'warning' : 'error' })
  } finally {
    askingAi.value = false
  }
}
function useAiScore() {
  if (ai.value?.score != null) score.value = ai.value.score
}

const shareOpen = ref(false)

async function remove() {
  if (!mock.value) return
  if (!await confirm({ title: t('speakingMock.deleteTitle'), description: t('speakingMock.deleteText', { name: mock.value.candidateName }), confirmLabel: t('common.delete'), color: 'error' })) return
  try {
    await $fetch(`/api/teacher/speaking-mocks/${id}`, { method: 'DELETE' })
    await navigateTo('/teacher/speaking-mock')
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  }
}
</script>

<template>
  <AppPage
    :title="mock?.candidateName ?? t('speakingMock.title')"
    icon="i-lucide-mic-vocal"
    back="/teacher/speaking-mock"
  >
    <template #actions>
      <UButton
        v-if="mock?.status === 'IN_PROGRESS' && data?.speaking.length"
        :to="`/teacher/speaking-mock/${id}/run`"
        :label="t('speakingMock.continue')"
        icon="i-lucide-play"
      />
      <UButton
        v-if="mock?.status === 'DONE'"
        :label="mock.shareToken ? t('speakingMock.shared') : t('speakingMock.share')"
        :icon="mock.shareToken ? 'i-lucide-link' : 'i-lucide-share-2'"
        :color="mock.shareToken ? 'success' : 'primary'"
        :variant="mock.shareToken ? 'soft' : 'solid'"
        data-testid="mock-share"
        @click="shareOpen = true"
      />
      <UDropdownMenu
        v-if="mock"
        :items="[[{ label: t('speakingMock.rename'), icon: 'i-lucide-pencil', onSelect: editName }], [{ label: t('common.delete'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: remove }]]"
        :content="{ align: 'end' }"
      >
        <UButton
          icon="i-lucide-ellipsis-vertical"
          color="neutral"
          variant="ghost"
          :aria-label="t('speakingMock.actions')"
        />
      </UDropdownMenu>
    </template>

    <UEmpty
      v-if="error || !mock"
      icon="i-lucide-circle-alert"
      :title="t('speakingMock.notFound')"
      :description="errorMessage(error)"
      :actions="[{ label: t('speakingMock.backToList'), to: '/teacher/speaking-mock', color: 'neutral', variant: 'outline' }]"
    />

    <div
      v-else
      class="grid lg:grid-cols-[minmax(0,1fr)_20rem] gap-6 items-start max-w-6xl w-full"
    >
      <div class="flex flex-col gap-4 min-w-0">
        <!-- Who and what -->
        <div class="flex flex-col gap-2">
          <form
            v-if="editingName"
            class="flex items-center gap-2 max-w-md"
            @submit.prevent="saveName"
          >
            <UInput
              v-model="nameDraft"
              maxlength="80"
              autofocus
              class="flex-1"
              :aria-label="t('speakingMock.candidateName')"
              data-testid="mock-rename"
            />
            <UButton
              type="submit"
              :label="t('common.save')"
              size="sm"
            />
            <UButton
              :label="t('common.cancel')"
              size="sm"
              color="neutral"
              variant="ghost"
              @click="editingName = false"
            />
          </form>
          <dl class="flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <div class="flex gap-1.5">
              <dt class="text-muted">
                {{ t('speakingMock.test') }}:
              </dt>
              <dd class="font-medium text-highlighted">
                {{ mock.testTitle }}
              </dd>
            </div>
            <div class="flex gap-1.5">
              <dt class="text-muted">
                {{ t('speakingMock.date') }}:
              </dt>
              <dd class="font-medium text-highlighted tabular-nums">
                {{ when(mock.createdAt) }}
              </dd>
            </div>
            <div class="flex gap-1.5">
              <dt class="text-muted">
                {{ t('speakingMock.answers') }}:
              </dt>
              <dd class="font-medium text-highlighted tabular-nums">
                {{ data?.responses.length ?? 0 }} / {{ turns || '—' }}
              </dd>
            </div>
          </dl>
        </div>

        <UAlert
          v-if="onDevice"
          icon="i-lucide-cloud-upload"
          color="info"
          variant="subtle"
          :title="t('speakingMock.onDevice', { n: onDevice }, onDevice)"
          :description="t('speakingMock.onDeviceText')"
          :actions="[{ label: t('common.tryAgain'), icon: 'i-lucide-refresh-cw', loading: sending, onClick: () => { sendNow() } }]"
          data-testid="mock-on-device"
        />
        <UAlert
          v-if="mock.status === 'IN_PROGRESS'"
          icon="i-lucide-circle-dashed"
          color="warning"
          variant="subtle"
          :title="t('speakingMock.unfinished')"
          :description="t('speakingMock.unfinishedText', { n: missing }, missing)"
        />
        <UAlert
          v-else-if="missing"
          icon="i-lucide-triangle-alert"
          color="warning"
          variant="subtle"
          :title="t('speakingMock.someLost', { n: missing }, missing)"
        />
        <UAlert
          v-if="!data?.speaking.length"
          icon="i-lucide-file-x"
          color="neutral"
          variant="subtle"
          :title="t('speakingMock.testGone')"
          :description="t('speakingMock.testGoneText')"
        />

        <!-- The AI examiner -->
        <template v-if="mock.status === 'DONE' && data?.aiEnabled && data.responses.length">
          <AiWritingFeedback
            v-if="ai?.status === 'DONE'"
            :key="ai.id"
            skill="SPEAKING"
            exam="MULTILEVEL"
            :review-id="ai.id"
          />
          <UCard
            v-else
            :ui="{ body: 'p-4 sm:p-5' }"
            data-testid="mock-ai"
          >
            <div class="flex flex-col sm:flex-row sm:items-center gap-4">
              <div class="size-11 shrink-0 rounded-xl bg-primary/10 text-primary grid place-items-center">
                <UIcon
                  :name="ai?.status === 'PENDING' ? 'i-lucide-loader-circle' : 'i-lucide-sparkles'"
                  class="size-5"
                  :class="ai?.status === 'PENDING' && 'animate-spin'"
                />
              </div>
              <div class="flex-1 min-w-0">
                <p class="font-semibold text-highlighted">
                  {{ ai?.status === 'PENDING' ? t('speakingMock.aiListening') : t('speakingMock.aiTitle') }}
                </p>
                <p class="text-sm text-muted text-pretty">
                  {{ ai?.status === 'PENDING' ? t('speakingMock.aiWait') : ai?.status === 'FAILED' ? ai.error : t('speakingMock.aiText') }}
                </p>
                <p
                  v-if="!ai && data.aiLeft != null"
                  class="text-xs text-dimmed mt-1"
                >
                  {{ t('speakingMock.aiLeft', { n: data.aiLeft }, data.aiLeft) }}
                </p>
              </div>
              <UButton
                v-if="ai?.status !== 'PENDING'"
                :label="ai?.status === 'FAILED' ? t('common.tryAgain') : t('speakingMock.aiMark')"
                icon="i-lucide-wand-sparkles"
                :loading="askingAi"
                :disabled="data.aiLeft === 0"
                class="justify-center"
                data-testid="mock-ai-start"
                @click="askAi"
              />
            </div>
          </UCard>
        </template>

        <!-- The answers, part by part -->
        <UCard
          v-for="p in data?.speaking ?? []"
          :key="p.id"
          :ui="{ header: 'px-4 py-3 sm:px-5', body: 'p-4 sm:p-5' }"
        >
          <template #header>
            <h2 class="font-semibold text-highlighted">
              <template v-if="p.title?.startsWith(speakingPartLabel(p.partNumber, 'MULTILEVEL'))">
                {{ p.title }}
              </template>
              <template v-else>
                {{ speakingPartLabel(p.partNumber, 'MULTILEVEL') }}<span
                  v-if="p.title"
                  class="font-normal text-muted"
                > · {{ p.title }}</span>
              </template>
            </h2>
          </template>
          <SpeakingAnswers
            :part="p"
            :recordings="data?.responses ?? []"
            :empty-text="t('speakingMock.notRecorded')"
          />
        </UCard>
      </div>

      <!-- The teacher's mark -->
      <UCard
        class="lg:sticky lg:top-4"
        :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-4' }"
      >
        <div class="flex items-center justify-between gap-2">
          <h2 class="font-semibold text-highlighted">
            {{ t('speakingMock.mark') }}
          </h2>
          <UBadge
            v-if="score !== null && scoreOk"
            :label="cefrOf(score) ?? ''"
            :color="scoreColor(score)"
            variant="subtle"
          />
        </div>
        <div
          v-if="ai?.status === 'DONE' && ai.score != null"
          class="flex items-center gap-3 rounded-lg bg-primary/8 ring ring-primary/20 px-3 py-2.5"
          data-testid="mock-ai-suggestion"
        >
          <UIcon
            name="i-lucide-sparkles"
            class="size-4 shrink-0 text-primary"
          />
          <p class="flex-1 min-w-0 text-sm text-toned">
            {{ t('speakingMock.aiSuggests') }}
            <span class="font-semibold text-highlighted tabular-nums">{{ ai.score }} / 75</span>
            <span class="text-muted"> · {{ cefrOf(ai.score) }}</span>
          </p>
          <UButton
            v-if="score !== ai.score"
            :label="t('speakingMock.aiUse')"
            size="xs"
            variant="soft"
            data-testid="mock-ai-use"
            @click="useAiScore"
          />
        </div>
        <UFormField
          :label="t('speakingMock.score')"
          :help="t('speakingMock.scoreHelp')"
          :error="scoreOk ? undefined : t('speakingMock.scoreRange')"
        >
          <UInputNumber
            v-model="score"
            :min="0"
            :max="75"
            :step="1"
            class="w-full"
            data-testid="mock-score"
          />
        </UFormField>
        <UFormField :label="t('speakingMock.feedback')">
          <UTextarea
            v-model="feedback"
            :rows="6"
            autoresize
            :maxrows="16"
            :placeholder="t('speakingMock.feedbackPlaceholder')"
            class="w-full"
            data-testid="mock-feedback"
          />
        </UFormField>
        <div class="flex items-center gap-2">
          <UButton
            :label="t('speakingMock.saveMark')"
            :loading="saving"
            :disabled="!dirty || !scoreOk"
            data-testid="mock-save-mark"
            @click="saveMark"
          />
          <UButton
            v-if="mock.score !== null"
            :label="t('speakingMock.clearMark')"
            color="neutral"
            variant="ghost"
            @click="score = null"
          />
        </div>
        <p
          v-if="mock.gradedAt"
          class="text-xs text-muted"
        >
          {{ t('speakingMock.markedOn', { date: when(mock.gradedAt) }) }}
        </p>
      </UCard>
    </div>
    <TeacherSpeakingMockShare
      v-if="mock"
      v-model:open="shareOpen"
      :mock-id="id"
      :candidate-name="mock.candidateName"
      :token="mock.shareToken"
      :share-ai="mock.shareAi"
      :ai-done="ai?.status === 'DONE'"
      :score="mock.score"
      @changed="refresh"
    />
  </AppPage>
</template>
