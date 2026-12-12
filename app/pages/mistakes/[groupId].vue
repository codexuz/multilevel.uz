<script setup lang="ts">
import type { MistakeGroup, MistakeTab } from '#shared/utils/mistakes'
import type { AudioRange } from '#shared/utils/full-recording'
import type { QuestionGroup } from '~/types/ielts'
import type { AnswerMap } from '~/types/exam'

/**
 * One task of the mistakes notebook, to answer again: the passage or the recording beside the
 * questions, as they were sat. Checking marks it (a right answer masters the question), then shows
 * the keys, and the explanations if the result had them opened.
 */
const { t } = useI18n()
const route = useRoute()
const toast = useToast()
const id = computed(() => String(route.params.groupId))

interface Task {
  group: QuestionGroup
  part: { id: string, skill: 'LISTENING' | 'READING', exam: string, partNumber: number, title: string | null, passage: string | null, audioUrl: string | null, audioRange: AudioRange | null }
  test: { title: string, slug: string } | null
  saved: boolean
  items: { itemId: string, number: number, status: 'OPEN' | 'MASTERED' | 'SAVED' | null, lastAnswer: string | null }[]
}
interface Checked { group: QuestionGroup, correct: number | null, total: number, explanations: boolean, attemptId: string, transcriptUrl: string | null }

const { data: task, error } = await useFetch<Task>(() => `/api/me/mistakes/${id.value}`)
const { data: list, refresh: refreshList } = await useFetch<{ groups: MistakeGroup[], counts: Record<MistakeTab, number> }>('/api/me/mistakes', { lazy: true, server: false })
useSeoMeta({ title: () => t('mistakes.retryTitle'), robots: 'noindex' })

const question = computed(() => (task.value ? toRenderQuestion(task.value.group, task.value.part.skill) : null))
const itemOf = computed(() => Object.fromEntries((task.value?.items ?? []).map(i => [i.number, i.itemId])))
const openNumbers = computed(() => (task.value?.items ?? []).filter(i => i.status === 'OPEN').map(i => i.number))
const lastWrong = computed(() => (task.value?.items ?? []).filter(i => i.status === 'OPEN' && i.lastAnswer))

const answers = ref<AnswerMap>({})
const result = ref<Checked | null>(null)
const revealed = ref(false)
const checking = ref(false)
const saved = ref(false)
watch(task, (v) => { saved.value = !!v?.saved }, { immediate: true })
watch(id, () => {
  answers.value = {}
  result.value = null
  revealed.value = false
})

const answeredCount = computed(() => Object.values(answers.value).filter(v => String(v ?? '').trim()).length)

async function check(reveal = false) {
  if (!task.value) return
  checking.value = true
  try {
    const body = { reveal, answers: Object.fromEntries(Object.entries(answers.value).filter(([n]) => itemOf.value[Number(n)]).map(([n, v]) => [itemOf.value[Number(n)]!, v ?? ''])) }
    result.value = await $fetch<Checked>(`/api/me/mistakes/${id.value}/check`, { method: 'POST', body })
    revealed.value = reveal
    if (!reveal) refreshList()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    checking.value = false
  }
}
function again() {
  answers.value = {}
  result.value = null
  revealed.value = false
}

async function toggleSave() {
  try {
    await $fetch(`/api/me/mistakes/${id.value}/save`, { method: 'POST', body: { saved: !saved.value } })
    saved.value = !saved.value
    toast.add({ title: saved.value ? t('mistakes.savedToast') : t('mistakes.unsavedToast'), color: 'neutral' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
async function markMastered() {
  try {
    await $fetch(`/api/me/mistakes/${id.value}/master`, { method: 'POST', body: { mastered: true } })
    toast.add({ title: t('mistakes.masteredToast'), color: 'success' })
    await refreshList()
    navigateTo(next.value ? `/mistakes/${next.value}` : '/mistakes')
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}

/** The questions put right now, of those that were open. */
const fixed = computed(() => (result.value && !revealed.value ? (result.value.group.items ?? []).filter(i => i.isCorrect && openNumbers.value.includes(i.number)).length : 0))
const allRight = computed(() => !!result.value && !revealed.value && result.value.correct === result.value.total)
const next = computed(() => (list.value ? nextOpen(list.value.groups, id.value) : null))
const leftOpen = computed(() => list.value?.counts.OPEN ?? null)

const passage = computed(() => {
  const html = task.value?.part.passage
  if (!html) return null
  if (result.value?.explanations) return highlightPassage(html, result.value.group.items ?? []).html
  return html
})
/** A passage worth a column of its own (Multilevel Part 1 keeps its text in the questions, with one line here). */
const sideBySide = computed(() => task.value?.part.skill === 'LISTENING' ? !!task.value.part.audioUrl : stripHtml(task.value?.part.passage ?? '').trim().length > 400)
const label = computed(() => task.value ? `${skillLabel(task.value.part.skill)} ${t('part.part', { n: task.value.part.partNumber })}${task.value.part.title ? ` — ${task.value.part.title}` : ''}` : '')
const menu = computed(() => [[
  { label: saved.value ? t('mistakes.unsave') : t('mistakes.save'), icon: saved.value ? 'i-lucide-bookmark-x' : 'i-lucide-bookmark', onSelect: toggleSave },
  ...(openNumbers.value.length ? [{ label: t('mistakes.gotIt'), icon: 'i-lucide-badge-check', onSelect: markMastered }] : []),
  ...(task.value?.test?.slug ? [{ label: t('mistakes.openTest'), icon: 'i-lucide-external-link', to: `/tests/${task.value.test.slug}` }] : [])
]])
</script>

<template>
  <AppPage
    :title="t('mistakes.title')"
    back="/mistakes"
  >
    <template #actions>
      <UButton
        :icon="saved ? 'i-lucide-bookmark-check' : 'i-lucide-bookmark'"
        :color="saved ? 'primary' : 'neutral'"
        variant="ghost"
        :label="saved ? t('mistakes.savedShort') : t('mistakes.save')"
        :aria-pressed="saved"
        @click="toggleSave"
      />
      <UDropdownMenu :items="menu">
        <UButton
          icon="i-lucide-ellipsis"
          color="neutral"
          variant="ghost"
          square
          :aria-label="t('mistakes.more')"
        />
      </UDropdownMenu>
    </template>

    <div
      v-if="error"
      class="flex flex-col items-center text-center gap-2 py-16"
    >
      <MeeMascot
        mood="oops"
        :size="120"
      />
      <p class="font-semibold text-highlighted">
        {{ t('mistakes.notFound') }}
      </p>
      <UButton
        to="/mistakes"
        :label="t('mistakes.backToList')"
        variant="soft"
        class="mt-2"
      />
    </div>

    <template v-else-if="task && question">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p class="text-sm text-muted min-w-0 truncate">
          {{ task.test?.title }}
        </p>
        <UBadge
          v-if="leftOpen != null"
          :label="t('mistakes.leftOpen', { n: leftOpen }, leftOpen)"
          color="neutral"
          variant="soft"
          size="sm"
          class="ms-auto"
        />
      </div>

      <div
        class="grid gap-6 lg:items-start"
        :class="sideBySide ? 'lg:grid-cols-2' : 'max-w-3xl w-full mx-auto'"
      >
        <!-- the material: the passage, or the recording -->
        <section
          class="rounded-xl ring ring-default bg-default overflow-hidden"
          :class="{ 'lg:sticky lg:top-0': sideBySide }"
        >
          <div class="px-4 py-3 border-b border-default bg-muted">
            <p class="text-sm font-bold text-highlighted">
              {{ label }}
            </p>
          </div>
          <div
            v-if="task.part.skill === 'READING' && passage"
            class="overflow-y-auto px-4 md:px-6 py-4"
            :class="sideBySide ? 'max-h-[60vh] lg:max-h-[calc(100dvh-14rem)]' : 'text-sm text-toned'"
          >
            <WordsPicker :part-id="task.part.id">
              <div
                class="rich-content reading-passage leading-7"
                v-html="passage"
              />
            </WordsPicker>
          </div>
          <div
            v-else-if="task.part.skill === 'LISTENING' && task.part.audioUrl"
            :class="result?.transcriptUrl ? 'h-[50vh] lg:h-[calc(100dvh-14rem)]' : ''"
          >
            <ReviewTranscriptPanel
              :audio-url="task.part.audioUrl"
              :transcript-url="result?.transcriptUrl ?? null"
              :title="task.part.title"
              :range="task.part.audioRange"
            />
            <p
              v-if="!result"
              class="px-4 py-3 text-xs text-muted"
            >
              {{ t('mistakes.transcriptAfter') }}
            </p>
          </div>
          <p
            v-else
            class="px-4 py-6 text-sm text-muted"
          >
            {{ t('mistakes.noMaterial') }}
          </p>
        </section>

        <!-- the questions -->
        <section class="flex flex-col gap-4 min-w-0">
          <div
            v-if="!result && lastWrong.length"
            class="flex flex-wrap items-center gap-1.5 text-xs text-muted"
          >
            <span>{{ t('mistakes.lastTime') }}</span>
            <span
              v-for="i in lastWrong"
              :key="i.itemId"
              class="inline-flex items-center gap-1 rounded-md bg-error/10 text-error px-1.5 py-0.5 font-medium tabular-nums max-w-48"
            >{{ i.number }} <span class="truncate font-normal line-through decoration-error/60">{{ i.lastAnswer }}</span></span>
          </div>

          <!-- the outcome of a check -->
          <div
            v-if="result && !revealed"
            class="flex items-center gap-3 sm:gap-4 rounded-xl px-4 py-3"
            :class="allRight ? 'bg-success/10 ring ring-success/25' : 'bg-warning/10 ring ring-warning/25'"
            role="status"
          >
            <MeeMascot
              :mood="allRight ? 'cheer' : fixed ? 'happy' : 'oops'"
              :size="72"
              class="shrink-0 -my-1"
            />
            <div class="min-w-0">
              <p class="font-semibold text-highlighted">
                {{ allRight ? t('mistakes.allRight') : t('mistakes.someRight', { correct: result.correct ?? 0, total: result.total }) }}
              </p>
              <p class="text-sm text-toned">
                {{ fixed ? t('mistakes.fixed', { n: fixed }, fixed) : t('mistakes.keepGoing') }}
              </p>
            </div>
          </div>

          <div class="rounded-xl ring ring-default bg-default px-4 md:px-5 py-4">
            <WordsPicker :part-id="task.part.id">
              <ExamQuestionRenderer
                v-if="!result"
                :question="question"
                :answers="answers"
                @answer="(n, v) => (answers[n] = v)"
              />
              <ReviewGroup
                v-else
                :group="result.group"
                show-key
              />
            </WordsPicker>
          </div>

          <p
            v-if="result && !result.explanations"
            class="text-xs text-muted flex items-start gap-1.5"
          >
            <UIcon
              name="i-lucide-lock"
              class="size-3.5 mt-0.5 shrink-0"
            />
            <span>
              {{ t('mistakes.whyLocked') }}
              <ULink
                :to="`/results/${result.attemptId}`"
                class="text-primary font-medium"
              >{{ t('mistakes.openResult') }}</ULink>
            </span>
          </p>

          <div class="flex flex-wrap items-center gap-2 sticky bottom-3 z-10 rounded-xl bg-default ring ring-default shadow-lg shadow-brand-950/10 px-3 py-2.5">
            <template v-if="!result">
              <UButton
                icon="i-lucide-check-check"
                :label="t('mistakes.check')"
                :loading="checking && !revealed"
                :disabled="!answeredCount"
                @click="check(false)"
              />
              <UButton
                :label="t('mistakes.showAnswers')"
                color="neutral"
                variant="ghost"
                :disabled="checking"
                @click="check(true)"
              />
            </template>
            <template v-else>
              <UButton
                v-if="next"
                :to="`/mistakes/${next}`"
                trailing-icon="i-lucide-arrow-right"
                :label="t('mistakes.next')"
              />
              <UButton
                v-else
                to="/mistakes"
                icon="i-lucide-party-popper"
                :label="t('mistakes.done')"
              />
              <UButton
                icon="i-lucide-rotate-ccw"
                :label="t('mistakes.again')"
                color="neutral"
                variant="soft"
                @click="again"
              />
              <UButton
                :to="`/tutor?group=${id}`"
                icon="i-lucide-sparkles"
                :label="t('mistakes.askTutor')"
                :aria-label="t('mistakes.askTutor')"
                color="neutral"
                variant="ghost"
                class="ms-auto"
                :ui="{ label: 'max-sm:hidden' }"
              />
            </template>
          </div>
        </section>
      </div>
    </template>
  </AppPage>
</template>
