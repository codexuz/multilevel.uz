<script setup lang="ts">
import type { QuestionEmits, QuestionProps } from '~/types/question-props'
import { choicesReusable } from '#shared/utils/choice-reuse'

/**
 * Matching headings, features and sentence endings as the computer-delivered IELTS has them: the
 * list of choices, and a gap for each question to move one into (drag, or click and click).
 */
const props = defineProps<QuestionProps & { mode: 'headings' | 'features' | 'endings' }>()
const emit = defineEmits<QuestionEmits>()
const { focus } = useQuestionFocus()

const entries = computed<[string, string][]>(() => {
  const q = props.question
  if (props.mode === 'headings' && q.headingOptions) {
    return Object.entries(q.headingOptions).sort(([a], [b]) => romanToInt(a) - romanToInt(b))
  }
  if (q.options?.length) return [...q.options].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)).map(o => [o.optionKey, o.optionText])
  // Listening matching information drawn as a box of letters: its letters as the grid had them.
  if (q.type === 'MATCHING_INFORMATION') {
    if (q.headingOptions) return Object.entries(q.headingOptions).sort(([a], [b]) => a.localeCompare(b)) as [string, string][]
    return ['A', 'B', 'C', 'D', 'E', 'F'].map(k => [k, ''] as [string, string])
  }
  return []
})
const textFor = (key?: string) => {
  const found = entries.value.find(e => e[0] === key)
  if (!found) return key ?? ''
  return props.mode === 'features' ? `${found[0]}  ${found[1] ?? ''}`.trim() : (found[1] || found[0])
}
const subs = computed(() => props.question.questions ?? [])
/** Each sentence beginning cut at its gap, when it has one. */
const cuts = computed(() => new Map(subs.value.map(s => [s.questionNumber ?? 0, splitAtGap(s.questionText ?? '')])))

const dnd = useTokenDrop({
  nums: () => subs.value.map(s => s.questionNumber ?? 0),
  answers: () => props.answers,
  disabled: () => props.disabled,
  emit: (n, v) => emit('answer', n, v),
  // Listening: a choice leaves the list once placed, unless the task lets it answer several
  // questions (choicesReusable). Reading as always: a feature (a person, a date) may repeat.
  reuse: () => (props.question.skill === 'LISTENING'
    ? choicesReusable({ reuse: props.question.reuse, type: props.question.type, skill: props.question.skill, instruction: props.question.instruction, optionCount: entries.value.length, questionCount: subs.value.length })
    : props.mode === 'features')
})

// Heading gaps whose paragraph the passage marks (insertHeadingSlots) are put there.
const slotted = ref(new Set<number>())
function findSlots() {
  if (props.mode !== 'headings' || typeof document === 'undefined') return
  slotted.value = new Set(subs.value.map(s => s.questionNumber ?? 0).filter(n => document.getElementById(`heading-slot-${n}`)))
}
onMounted(findSlots)
watch(() => props.question, () => nextTick(findSlots))

const listTitle = computed(() => ({ headings: 'List of Headings', features: '', endings: 'List of Endings' })[props.mode])

const review = useReviewMarks()
/** The right answer beside a wrong one: from the marks on a reviewed paper, else from the key in hand. */
const keyText = (n: number, correct?: string) => {
  if (review.marks) return review.keyFor(n).map(textFor).join(' / ')
  return props.showResults && props.answers[n] !== correct && correct ? textFor(correct) : ''
}

function state(n: number, correct?: string) {
  if (review.marks) return review.gapState(n)
  const v = props.answers[n]
  if (props.showResults && (v || correct)) return v === correct ? 'is-correct' : 'is-wrong'
  return ''
}

/** A question's gap: what is in it, and moving a choice into it or out of it. */
const gapBind = (n: number, correct?: string) => ({
  n,
  text: props.answers[n] ? textFor(props.answers[n]) : '',
  state: state(n, correct),
  over: dnd.over.value === n,
  disabled: props.disabled
})
const gapOn = (n: number) => ({
  focus: () => focus(n),
  pick: () => dnd.clickGap(n),
  take: (e: DragEvent) => dnd.dragToken(props.answers[n]!, e, n),
  enter: () => { dnd.over.value = n },
  leave: () => { dnd.over.value = null },
  drop: (e: DragEvent) => dnd.dropOnGap(n, e)
})
</script>

<template>
  <div>
    <IxQuestionsHeading :question="question" />

    <p v-if="listTitle" class="ix-tokens-title">
      {{ listTitle }}
    </p>
    <div
      class="ix-tokens"
      :class="{ 'is-over': dnd.over.value === 'list', 'is-listening': question.skill === 'LISTENING' }"
      @dragover.prevent="dnd.over.value = 'list'"
      @dragleave="dnd.over.value = null"
      @drop.prevent="dnd.dropOnList($event)"
    >
      <button
        v-for="[key] in entries"
        :key="key"
        type="button"
        class="ix-token"
        :class="{ 'is-used': dnd.used(key), 'is-picked': dnd.picked.value === key }"
        :draggable="!disabled"
        :disabled="disabled"
        @click="dnd.clickToken(key)"
        @dragstart="dnd.dragToken(key, $event)"
      >
        {{ textFor(key) }}
      </button>
    </div>
    <div style="margin-top: 20px">
      <template v-for="sub in subs" :key="sub.questionNumber">
        <!-- A heading gap that has its place in the passage goes there, above its paragraph. -->
        <Teleport v-if="slotted.has(sub.questionNumber ?? 0)" :to="`#heading-slot-${sub.questionNumber}`">
          <IxQuestionsDropGap v-bind="gapBind(sub.questionNumber ?? 0, sub.correctAnswer)" block v-on="gapOn(sub.questionNumber ?? 0)" />
          <span v-if="keyText(sub.questionNumber ?? 0, sub.correctAnswer)" class="ix-key is-block">{{ keyText(sub.questionNumber ?? 0, sub.correctAnswer) }}</span>
        </Teleport>
        <!-- A sentence beginning with its gap in it ("___" or "{n}") takes the ending there. -->
        <div v-else-if="cuts.get(sub.questionNumber ?? 0)" class="ix-item">
          <div class="ix-prompt ix-gapline">
            <IxQuestionsNum :n="sub.questionNumber ?? 0" />
            <span>
              {{ cuts.get(sub.questionNumber ?? 0)!.before }}<IxQuestionsDropGap v-bind="gapBind(sub.questionNumber ?? 0, sub.correctAnswer)" v-on="gapOn(sub.questionNumber ?? 0)" />{{ cuts.get(sub.questionNumber ?? 0)!.after }}
              <span v-if="keyText(sub.questionNumber ?? 0, sub.correctAnswer)" class="ix-key">{{ keyText(sub.questionNumber ?? 0, sub.correctAnswer) }}</span>
            </span>
          </div>
        </div>
        <div v-else class="ix-item">
          <div class="ix-prompt" style="margin-bottom: 6px">
            <IxQuestionsNum :n="sub.questionNumber ?? 0" />
            <span>{{ sub.questionText }}</span>
          </div>
          <IxQuestionsDropGap v-bind="gapBind(sub.questionNumber ?? 0, sub.correctAnswer)" block v-on="gapOn(sub.questionNumber ?? 0)" />
          <span v-if="keyText(sub.questionNumber ?? 0, sub.correctAnswer)" class="ix-key">{{ keyText(sub.questionNumber ?? 0, sub.correctAnswer) }}</span>
        </div>
      </template>
    </div>
  </div>
</template>
