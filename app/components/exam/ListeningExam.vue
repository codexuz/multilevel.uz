<script setup lang="ts">
import type { AudioRange } from '#shared/utils/full-recording'
import type { AnswerMap, PartData } from '~/types/exam'

const { t } = useI18n()

const props = withDefaults(defineProps<{
  parts: PartData[]
  reviewMinutes?: number
  audioUrl?: string
  partAudioUrls?: Record<number, string>
  /** A part sat on its own with no recording of its own: its stretch of the full recording. */
  audioRange?: AudioRange | null
  /** Each part's confirmed stretch of the full recording, by index (practice jumps to it). */
  partRanges?: Record<number, AudioRange | null | undefined>
  /** Answers already saved, when coming back to an attempt. */
  initialAnswers?: AnswerMap
  leaveTo?: string
  /**
   * The recording has already played in this attempt (a mock reopened after a crash or a move to
   * another computer): no Play, no audio, straight back to the questions on the time left.
   */
  noReplay?: boolean
  /** Time left on the server's clock, for a paper that carries on without its recording. */
  resumeSeconds?: number | null
  /** Practice mode: untimed with full interactive audio player (play/pause/seek/speed). */
  practice?: boolean
}>(), { reviewMinutes: 2, initialAnswers: () => ({}), practice: false })

const emit = defineEmits<{
  start: []
  submit: [answers: AnswerMap]
  saveProgress: [answers: AnswerMap]
  /** The recording began: the page records it, so it is never played twice. */
  audioStarted: []
}>()

const session = useExamSession(() => props.parts)
session.answers.value = { ...props.initialAnswers }
session.running.value = false

const showOverlay = ref(!props.noReplay && !props.practice)
const timerSeconds = ref(props.noReplay ? Math.max(0, props.resumeSeconds ?? props.reviewMinutes * 60) : props.reviewMinutes * 60)
if (props.practice) {
  session.started.value = true
  session.running.value = false
} else if (props.noReplay) {
  session.started.value = true
  session.running.value = true
}
const notesOpen = ref(false)
const notes = ref('')
// The full recording, or each part's in turn with the paper following it; then review time.
const playback = useListeningPlayback({
  fullUrl: () => props.audioUrl,
  fullRange: () => props.audioRange,
  partUrls: () => props.partAudioUrls,
  partCount: () => props.parts.length,
  onPart: i => session.setPart(i),
  done: startReview
})
const audioPlaying = playback.playing

// Every answer, and every move between parts, goes to the page to be kept.
watch([session.answers, session.currentPart], () => {
  if (session.started.value && !session.submitted.value) emit('saveProgress', session.answers.value)
})

function startReview() {
  if (props.practice) return
  timerSeconds.value = props.reviewMinutes * 60
  session.running.value = true
}

function playAudio() {
  if (props.practice) return
  if (playback.start()) emit('audioStarted')
}

function begin(emitStart: boolean) {
  showOverlay.value = false
  session.started.value = true
  playAudio()
  if (emitStart) emit('start')
}

function submit() {
  if (session.submitted.value) return
  playback.stop()
  session.finish()
  emit('submit', session.answers.value)
}
</script>

<template>
  <ExamShell v-if="session.part.value">
    <UModal
      :open="showOverlay"
      :dismissible="false"
      :close="false"
      :ui="{ content: 'max-w-md', overlay: 'bg-black/70' }"
    >
      <template #content>
        <UEmpty
          icon="i-lucide-headphones"
          :title="t('exam.audioCheck')"
          :description="t('exam.audioCheckText')"
          size="lg"
          :actions="[{ label: 'Play', icon: 'i-lucide-play', color: 'error', size: 'lg', class: 'px-8', onClick: () => begin(true) }]"
          class="py-10"
        />
      </template>
    </UModal>

    <ExamHeader
      :initial-seconds="timerSeconds"
      :running="session.running.value"
      :started="session.started.value"
      :leave-to="leaveTo"
      :practice="practice"
      :part-label="session.part.value.partLabel"
      :question-number="session.currentQuestion.value"
      @start="begin(false)"
      @time-up="submit"
      @submit="submit"
      @notes="notesOpen = true"
    />

    <ExamPartHeader
      :label="session.part.value.partLabel"
      :instruction="session.part.value.instruction"
    >
      <template #badges>
        <UBadge
          v-if="!practice && noReplay"
          icon="i-lucide-volume-x"
          :label="t('exam.played')"
          color="neutral"
          variant="subtle"
          size="sm"
          class="rounded-full"
          data-testid="no-replay"
        />
        <UBadge
          v-else-if="!practice && audioPlaying"
          icon="i-lucide-volume-2"
          :label="t('exam.playing')"
          color="error"
          variant="subtle"
          size="sm"
          class="rounded-full"
        />
        <UBadge
          v-else-if="!practice && session.running.value"
          icon="i-lucide-hourglass"
          :label="t('exam.reviewTime')"
          color="warning"
          variant="subtle"
          size="sm"
          class="rounded-full"
        />
      </template>
    </ExamPartHeader>

    <ExamPracticeAudioBar
      v-if="practice"
      :full-url="audioUrl"
      :part-urls="partAudioUrls"
      :ranges="audioRange ? { 0: audioRange } : partRanges"
      :current-part="session.currentPart.value"
      :part-label="session.part.value.partLabel"
    />

    <div class="flex-1 min-h-0 overflow-hidden flex justify-center py-2 md:py-6">
      <div class="w-full lg:w-4/5 h-full">
        <ExamHighlightablePanel>
          <ExamQuestionPanel
            :questions="session.part.value.questions"
            :answers="session.answers.value"
            :disabled="!session.started.value || session.submitted.value"
            :show-results="session.submitted.value"
            class="lg:rounded-lg lg:border lg:border-default"
            @answer="session.answer"
          />
        </ExamHighlightablePanel>
      </div>
    </div>

    <ExamPartNavigator
      :parts="parts"
      :current-part="session.currentPart.value"
      :current-question="session.currentQuestion.value"
      :answers="session.answers.value"
      @update:current-part="session.setPart"
      @question="session.goToQuestion"
      @prev="session.prev"
      @next="session.next"
    />

    <ExamNotesSlideover
      v-model:open="notesOpen"
      v-model="notes"
      :title="t('exam.notes')"
    />
  </ExamShell>
</template>
