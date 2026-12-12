<script setup lang="ts">
import type { ReviewSection } from '~/types/ielts'

const { t } = useI18n()

/**
 * The marked paper, full screen, the way it was sat (pages/results/[id]/review.vue in the erp-lms
 * IELTS app): Reading with the passage beside the questions and the key's lines marked in it,
 * Listening with the recording and its transcript, Writing task by task, Speaking with the
 * recordings. A guest's result and a saved one are shown alike.
 */
const props = defineProps<{ view: ResultView, back: string }>()
// Words picked out of the passage go to My Words, with their meaning shown at once.
provideWordSaver({ mode: 'card' })
// Enable the draggable "Tarjima" selection translator on review pages.
provide(PRACTICE_TRANSLATOR_ENABLED, computed(() => true))

export interface ResultView {
  id?: string | null
  saved?: boolean
  skill: string
  partNumber?: number | null
  status: string
  test: { slug: string, title: string } | null
  /** IELTS | MULTILEVEL: a band (0–9) or a score out of 75. */
  exam?: string | null
  score?: number | null
  band?: number | null
  cefrLevel?: string | null
  feedback?: string | null
  recordings?: { partId: string, position?: number, audioUrl: string, durationSeconds?: number | null }[]
  review: { sections: (ReviewSection & { speaking?: any[], locked?: number, explanationsLeft?: number | null, explanationsLimit?: number | null })[] } | null
}

const section = computed(() => props.view.review?.sections?.[0] ?? null)
// The student's own saved result: each task can be saved to the mistakes notebook.
const { me } = useMe()
provideNotebookSaver(
  computed(() => (section.value?.parts ?? []).flatMap(p => (p.groups ?? []).map(g => g.id))),
  computed(() => !!props.view.saved && !!props.view.id && !!me.value && (props.view as { user?: { id: string } }).user?.id === me.value.id)
)
const route = useRoute()
const router = useRouter()
const current = ref(Math.max(0, Number(route.query.part) || 0))
watch(current, () => router.replace({ query: { ...route.query, part: current.value ? String(current.value) : undefined } }))

const parts = computed(() => section.value?.parts ?? [])
const part = computed(() => parts.value[current.value] ?? parts.value[0] ?? null)
const tasks = computed(() => section.value?.tasks ?? [])
const task = computed(() => tasks.value[current.value] ?? tasks.value[0] ?? null)
const speaking = computed(() => section.value?.speaking ?? [])

const showKey = ref(true)
// On a phone one pane shows at a time; jumping to a question shows the questions.
const pane = ref(0)
const questionsEl = ref<HTMLElement>()
const passageEl = ref<HTMLElement>()

// ─── Listening and Reading ───
const items = computed(() => (part.value ? partItems(part.value) : []))
const correct = computed(() => items.value.filter(i => i.isCorrect).length)
const groups = computed(() => (part.value ? sortedGroups(part.value) : []))
const highlighted = computed(() => {
  if (!part.value?.passage) return null
  return showKey.value ? highlightPassage(part.value.passage, items.value) : { html: part.value.passage, found: new Set<number>() }
})
const instruction = computed(() => {
  if (!items.value.length) return undefined
  return t('review.questionsRange', { from: items.value[0]!.number, to: items.value[items.value.length - 1]!.number, correct: correct.value, total: items.value.length })
})
const audioUrl = computed(() => mediaUrl(part.value?.audioUrl || section.value?.audioUrl) || null)
// A part heard only in the full recording: the full transcript, over its confirmed stretch when it has one.
const ownAudio = computed(() => !!part.value?.audioUrl)
const transcriptUrl = computed(() => mediaUrl(part.value?.transcriptUrl || (ownAudio.value ? null : section.value?.transcriptUrl)) || null)
const audioRange = computed(() => (!ownAudio.value && !part.value?.transcriptUrl ? part.value?.audioRange ?? null : null))
const transcriptPanel = ref<{ hear: (quote: string) => boolean } | null>(null)
provide(HEAR_QUOTE, {
  available: computed(() => section.value?.skill === 'LISTENING' && !!transcriptUrl.value && !!audioUrl.value),
  hear: quote => transcriptPanel.value?.hear(quote) ?? false
})

let pendingJump: number | null = null
function jump(n: number) {
  pendingJump = n
  pane.value = 1
  nextTick(() => requestAnimationFrame(() => {
    if (pendingJump == null) return
    const q = document.getElementById(`review-question-${pendingJump}`)
    q?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    q?.animate?.([{ backgroundColor: 'color-mix(in oklab, var(--ui-primary) 25%, transparent)' }, { backgroundColor: 'transparent' }], { duration: 1200 })
    document.getElementById(`evidence-${pendingJump}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    pendingJump = null
  }))
}
// Opened at a question (?q=, from the AI analysis): its part, and the question in view.
onMounted(() => {
  const q = Number(route.query.q)
  if (!q) return
  const at = parts.value.findIndex(p => partItems(p).some(i => i.number === q))
  if (at < 0) return
  current.value = at
  setTimeout(() => jump(q), 300)
})
watch(part, () => nextTick(() => {
  if (pendingJump != null) return
  questionsEl.value?.scrollTo({ top: 0 })
  passageEl.value?.scrollTo({ top: 0 })
}))

// ─── Writing ───
const taskTabs = computed(() => tasks.value.map((t, i) => ({ label: writingTaskLabel(t.task.taskNumber, section.value?.exam), value: i })))
const essay = computed(() => task.value?.essay ?? null)
const skillMeta = computed(() => SKILL_META[(section.value?.skill ?? 'READING') as keyof typeof SKILL_META])
</script>

<template>
  <div
    v-if="section"
    class="h-dvh flex flex-col bg-default"
  >
    <ReviewHeader
      v-model:show-key="showKey"
      :exam="section.exam ?? view.exam"
      :back="back"
      :title="view.test?.title ?? t('review.review')"
      :hide-toggle="section.skill === 'WRITING' || section.skill === 'SPEAKING'"
    >
      <template #center>
        <UBadge
          :icon="skillMeta.icon"
          :label="skillLabel(section.skill)"
          :color="skillMeta.color"
          variant="soft"
        />
      </template>
      <template #right>
        <UBadge
          v-if="hasResult(view)"
          :label="view.band != null ? `${t('result.band')} ${fmtBand(view.band)} · ${view.cefrLevel ?? bandCefr(view.band)}` : `${fmtScore(view.score)} / 75 · ${view.cefrLevel ?? cefrOf(view.score)}`"
          :color="resultColor(view)"
          variant="soft"
          class="max-sm:hidden tabular-nums"
        />
      </template>
    </ReviewHeader>

    <!-- Today's explanations used up: the key is shown, the reasons open again tomorrow -->
    <div
      v-if="section.locked"
      class="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2 border-b border-default bg-primary/5 text-sm"
    >
      <UIcon
        name="i-lucide-lightbulb"
        class="size-4 text-primary shrink-0"
      />
      <span class="text-toned flex-1 min-w-48">{{ t('review.lockedExplanations', { n: section.locked, limit: section.explanationsLimit ?? 10 }, section.locked) }}</span>
    </div>

    <!-- Listening and Reading -->
    <template v-if="(section.skill === 'LISTENING' || section.skill === 'READING') && part">
      <ReviewExplainBar
        :attempt-id="view.saved ? view.id : null"
        :part="part"
        :locked="section.locked"
      />
      <ExamPartHeader
        :label="`${skillLabel(section.skill)} ${t('part.part', { n: part.partNumber })}${part.title ? ` — ${part.title}` : ''}`"
        :instruction="instruction"
      >
        <template #badges>
          <UBadge
            :label="`${correct}/${items.length}`"
            :color="items.length && correct / items.length >= 0.7 ? 'success' : correct / (items.length || 1) >= 0.5 ? 'warning' : 'error'"
            variant="subtle"
            size="sm"
            class="tabular-nums"
          />
        </template>
      </ExamPartHeader>

      <div
        v-if="section.skill === 'LISTENING' && !transcriptUrl && audioUrl"
        class="shrink-0 px-4 py-2 border-b border-default bg-muted"
      >
        <AudioPlayer
          :src="audioUrl"
          compact
        />
      </div>

      <ExamPanes
        v-if="(section.skill === 'READING' && part.passage) || (section.skill === 'LISTENING' && transcriptUrl)"
        :key="part.id"
        v-model:pane="pane"
        :labels="[section.skill === 'LISTENING' ? t('review.transcript') : t('review.passage'), t('review.questions')]"
      >
        <template #first>
          <WordsPicker
            v-if="section.skill === 'LISTENING'"
            :part-id="part.id"
            class="h-full"
          >
            <ReviewTranscriptPanel
              ref="transcriptPanel"
              :audio-url="audioUrl"
              :transcript-url="transcriptUrl"
              :title="part.title"
              :range="audioRange"
            />
          </WordsPicker>
          <div
            v-else
            ref="passageEl"
            class="h-full overflow-y-auto px-4 md:px-6 py-4"
          >
            <WordsPicker :part-id="part.id">
              <p
                v-if="part.title"
                class="text-lg font-bold mb-4 text-highlighted"
              >
                {{ part.title }}
              </p>
              <div
                class="rich-content reading-passage leading-7"
                v-html="highlighted?.html"
              />
            </WordsPicker>
          </div>
        </template>
        <template #second>
          <div
            ref="questionsEl"
            class="h-full overflow-y-auto px-4 md:px-6 py-4"
          >
            <WordsPicker :part-id="part.id">
              <div class="space-y-8 pb-6">
                <ReviewGroup
                  v-for="g in groups"
                  :key="g.id"
                  :group="g"
                  :show-key="showKey"
                  :evidence-shown="highlighted?.found"
                />
              </div>
            </WordsPicker>
          </div>
        </template>
      </ExamPanes>

      <div
        v-else
        ref="questionsEl"
        class="flex-1 min-h-0 overflow-y-auto px-4 md:px-8 py-4"
      >
        <WordsPicker :part-id="part.id">
          <div class="max-w-4xl mx-auto space-y-8 pb-6">
            <ReviewGroup
              v-for="g in groups"
              :key="g.id"
              :group="g"
              :show-key="showKey"
            />
          </div>
        </WordsPicker>
      </div>

      <ReviewPartNav
        v-model="current"
        :parts="parts"
        @jump="jump"
      />
    </template>

    <!-- Writing -->
    <template v-else-if="section.skill === 'WRITING' && task">
      <div class="flex-1 min-h-0 overflow-y-auto bg-muted px-3 md:px-6 lg:px-8 py-4 md:py-6">
        <div class="max-w-7xl mx-auto space-y-4">
          <div class="grid lg:grid-cols-2 gap-4">
            <UCard>
              <template #header>
                <div class="flex items-center gap-2 flex-wrap">
                  <UIcon
                    name="i-lucide-file-text"
                    class="text-primary"
                  />
                  <span class="text-sm font-semibold">{{ writingTaskLabel(task.task.taskNumber, section.exam) }}</span>
                  <UBadge
                    :label="t('tests.atLeastWords', { n: task.task.minWords })"
                    color="neutral"
                    variant="outline"
                    size="sm"
                    class="ms-auto"
                  />
                </div>
              </template>
              <div
                class="rich-content text-sm leading-7"
                v-html="task.task.prompt"
              />
              <img
                v-if="task.task.imageUrl"
                :src="mediaUrl(task.task.imageUrl)"
                alt="The task's picture"
                class="mt-4 rounded-md border border-default w-full h-auto"
              >
            </UCard>

            <UCard>
              <template #header>
                <div class="flex items-center gap-2 flex-wrap">
                  <UIcon
                    name="i-lucide-pen-line"
                    class="text-success"
                  />
                  <span class="text-sm font-semibold">Your response</span>
                  <UBadge
                    v-if="essay"
                    :label="t('common.words', { n: essay.wordCount }, essay.wordCount)"
                    :color="essay.wordCount < task.task.minWords ? 'warning' : 'primary'"
                    variant="soft"
                    size="sm"
                    class="ms-auto"
                  />
                </div>
              </template>
              <p
                v-if="essay?.text"
                class="whitespace-pre-wrap leading-8 font-serif text-[15px]"
              >
                {{ essay.text }}
              </p>
              <UEmpty
                v-else
                icon="i-lucide-file-x"
                :title="t('review.nothingWritten')"
                variant="naked"
                size="sm"
              />
              <p
                v-if="essay && essay.wordCount < task.task.minWords"
                class="mt-3 text-xs text-warning"
              >
                {{ t('review.underMinimum', { n: task.task.minWords }) }}
              </p>
            </UCard>
          </div>

          <UCard v-if="essay?.feedback">
            <template #header>
              <div class="flex items-center gap-2">
                <UIcon
                  name="i-lucide-message-square-text"
                  class="text-warning"
                />
                <span class="text-sm font-semibold">Examiner's feedback</span>
              </div>
            </template>
            <p class="text-sm leading-7 whitespace-pre-wrap">
              {{ essay.feedback }}
            </p>
          </UCard>
        </div>
      </div>
      <div
        v-if="tasks.length > 1"
        class="shrink-0 border-t border-default bg-default px-2 py-1.5"
      >
        <UTabs
          v-model="current"
          :items="taskTabs"
          :content="false"
          class="w-full"
        />
      </div>
    </template>

    <!-- Speaking -->
    <template v-else-if="section.skill === 'SPEAKING'">
      <div class="flex-1 min-h-0 overflow-y-auto bg-muted px-3 md:px-6 py-4 md:py-6">
        <div class="max-w-3xl mx-auto space-y-4">
          <UCard
            v-for="p in speaking"
            :key="p.id"
          >
            <template #header>
              <div class="flex items-center gap-2">
                <UIcon
                  name="i-lucide-mic"
                  class="text-primary"
                />
                <span class="text-sm font-semibold">{{ speakingPartLabel(p.partNumber, p.exam ?? section.exam) }}<span v-if="p.title"> — {{ p.title.replace(/^Part [\d.]+\s*[—-]\s*/, '') }}</span></span>
              </div>
            </template>
            <SpeakingAnswers
              :part="{ ...p, imageUrl: null }"
              :recordings="view.recordings ?? []"
              :empty-text="t('review.noRecording')"
            />
          </UCard>
        </div>
      </div>
    </template>

    <div
      v-if="view.feedback"
      class="shrink-0 border-t border-default bg-default px-4 py-3"
    >
      <p class="text-sm">
        <span class="font-semibold">Examiner:</span> {{ view.feedback }}
      </p>
    </div>
  </div>
</template>
