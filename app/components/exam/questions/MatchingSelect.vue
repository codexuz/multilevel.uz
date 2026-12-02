<script setup lang="ts">
import type { QuestionEmits, QuestionProps } from '~/types/question-props'
import { choicesReusable } from '#shared/utils/choice-reuse'

const props = defineProps<QuestionProps & { mode: 'headings' | 'features' | 'endings' }>()
const emit = defineEmits<QuestionEmits>()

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

/** Each sentence beginning cut at its gap ("___" or "{n}"), when it has one: the ending's choice goes there. */
const cuts = computed(() => new Map((props.question.questions ?? []).map(s => [s.questionNumber ?? 0, splitAtGap(s.questionText ?? '')])))

const subs = computed(() => props.question.questions ?? [])
// Listening: unless a choice may answer several questions, one already chosen is not offered again.
// Reading as before: every letter offered to every question.
const reusable = computed(() => props.question.skill !== 'LISTENING' || choicesReusable({ reuse: props.question.reuse, type: props.question.type, skill: props.question.skill, instruction: props.question.instruction, optionCount: entries.value.length, questionCount: subs.value.length }))
const takenBy = computed(() => {
  const m = new Map<string, number>()
  if (reusable.value) return m
  for (const s of subs.value) {
    const v = props.answers[s.questionNumber ?? 0]
    if (v) m.set(v, s.questionNumber ?? 0)
  }
  return m
})
/** The choices a question's dropdown offers: its own, and those no other question has taken. */
const keysFor = (n: number) => entries.value.map(e => e[0]).filter(k => !takenBy.value.has(k) || takenBy.value.get(k) === n)

const listTitle = computed(() => ({ headings: 'List of headings', features: '', endings: 'Sentence endings' })[props.mode])
</script>

<template>
  <div>
    <ExamQuestionsHeading :question="question" />

    <UCard
      v-if="entries.length"
      variant="soft"
      class="mb-4"
      :ui="{ body: 'p-3 sm:p-3 space-y-1' }"
    >
      <p
        v-if="listTitle"
        class="text-xs font-bold uppercase text-muted mb-2"
      >
        {{ listTitle }}
      </p>
      <p
        v-for="[key, text] in entries"
        :key="key"
        :class="takenBy.has(key) ? 'opacity-40 line-through' : ''"
      >
        <strong>{{ key }}</strong>&nbsp;&nbsp;{{ text }}
      </p>
    </UCard>

    <div class="space-y-3">
      <div
        v-for="sub in question.questions ?? []"
        :key="sub.questionNumber"
        class="flex items-start gap-3"
      >
        <ExamQuestionsNum :n="sub.questionNumber ?? 0" />
        <div
          v-if="cuts.get(sub.questionNumber ?? 0)"
          class="flex-1 mt-0.5 leading-loose"
        >
          {{ cuts.get(sub.questionNumber ?? 0)!.before }}
          <ExamQuestionsKeySelect
            :n="sub.questionNumber ?? 0"
            :keys="keysFor(sub.questionNumber ?? 0)"
            :model-value="answers[sub.questionNumber ?? 0]"
            :correct="sub.correctAnswer"
            :disabled="disabled"
            :show-results="showResults"
            class="inline-flex align-middle mx-1"
            @answer="(n, v) => emit('answer', n, v)"
          />
          {{ cuts.get(sub.questionNumber ?? 0)!.after }}
        </div>
        <template v-else>
          <p class="flex-1 mt-0.5 leading-relaxed">
            {{ sub.questionText }}
          </p>
          <ExamQuestionsKeySelect
            :n="sub.questionNumber ?? 0"
            :keys="keysFor(sub.questionNumber ?? 0)"
            :model-value="answers[sub.questionNumber ?? 0]"
            :correct="sub.correctAnswer"
            :disabled="disabled"
            :show-results="showResults"
            @answer="(n, v) => emit('answer', n, v)"
          />
        </template>
      </div>
    </div>
  </div>
</template>
