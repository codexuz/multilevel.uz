<script setup lang="ts">
import type { QuestionEmits, QuestionProps } from '~/types/question-props'
import { choicesReusable } from '#shared/utils/choice-reuse'

const props = defineProps<QuestionProps>()
const emit = defineEmits<QuestionEmits>()

const labels = computed(() => {
  const q = props.question
  if (q.options?.length) return [...q.options].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)).map(o => o.optionKey)
  if (q.headingOptions) return sortKeys(Object.keys(q.headingOptions))
  return ['A', 'B', 'C', 'D', 'E', 'F']
})
// Listening: each letter for one question, unless the task says letters may repeat. Reading: as always.
const unique = computed(() => props.question.skill === 'LISTENING'
  && !choicesReusable({ reuse: props.question.reuse, type: props.question.type, skill: props.question.skill, instruction: props.question.instruction, optionCount: labels.value.length, questionCount: (props.question.questions ?? []).length }))
const rows = computed(() => (props.question.questions ?? []).map(s => ({ n: s.questionNumber ?? 0, text: withoutGapMarks(s.questionText ?? ''), correct: s.correctAnswer ?? '' })))
</script>

<template>
  <div>
    <IxQuestionsHeading :question="question" />
    <IxQuestionsRadioGrid :rows="rows" :keys="labels" :answers="answers" :disabled="disabled" :show-results="showResults" :unique="unique" @answer="(n, v) => emit('answer', n, v)" />
  </div>
</template>
