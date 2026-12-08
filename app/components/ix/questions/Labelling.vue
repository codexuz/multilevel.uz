<script setup lang="ts">
import type { QuestionEmits, QuestionProps } from '~/types/question-props'
import { choicesReusable } from '#shared/utils/choice-reuse'

const props = defineProps<QuestionProps & { mode: 'diagram' | 'map' }>()
const emit = defineEmits<QuestionEmits>()

const html = computed(() => props.question.questionText ?? '')
const imageSrc = computed(() => html.value.match(/<img[^>]+src="([^"]+)"/)?.[1] ?? null)

const gapSentences = computed(() => {
  const out: string[] = []
  const re = /<li[^>]*>([\s\S]*?)<\/li>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html.value)) !== null) {
    const t = m[1]!.replace(/<[^>]*>/g, '').trim()
    if (t) out.push(t)
  }
  return out
})

const remainingText = computed(() => html.value.replace(/<img[^>]*>/gi, '').replace(/<p>\s*<\/p>/gi, '').trim())
const options = computed(() => [...(props.question.options ?? [])].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)))

// Listening's plan/map: each place answers one question, unless the task says letters may repeat.
const unique = computed(() => props.mode === 'map' && props.question.skill === 'LISTENING'
  && !choicesReusable({ reuse: props.question.reuse, type: props.question.type, skill: props.question.skill, instruction: props.question.instruction, optionCount: options.value.length, questionCount: (props.question.questions ?? []).length }))
const rows = computed(() => (props.question.questions ?? []).map(s => ({ n: s.questionNumber ?? 0, text: s.questionText ?? '', correct: s.correctAnswer ?? '' })))

// A picture with a box of described choices ("A fresh air is removed", "B …"): drag (or click) a
// choice into each label's gap, as the computer-delivered IELTS does. Letters on a map alone stay a grid.
const described = computed(() => options.value.some(o => (o.optionText ?? '').trim() && o.optionText!.trim().toUpperCase() !== o.optionKey.toUpperCase()))
const { focus } = useQuestionFocus()
const boxTextFor = (key?: string) => {
  const o = options.value.find(x => x.optionKey.toUpperCase() === (key ?? '').toUpperCase())
  return o ? `${o.optionKey}  ${o.optionText ?? ''}`.trim() : (key ?? '')
}
const dnd = useTokenDrop({
  nums: () => rows.value.map(r => r.n),
  answers: () => props.answers,
  disabled: () => props.disabled,
  emit: (n, v) => emit('answer', n, v),
  // Each choice once, unless the task says choices may repeat or there are fewer of them than labels.
  reuse: () => choicesReusable({ reuse: props.question.reuse, type: props.question.type, skill: props.question.skill, instruction: props.question.instruction, optionCount: options.value.length, questionCount: rows.value.length })
})
const review = useReviewMarks()
const sameKey = (a?: string, b?: string) => (a ?? '').toUpperCase() === (b ?? '').toUpperCase()
const boxKeyText = (n: number, correct?: string) => {
  if (review.marks) return review.keyFor(n).map(boxTextFor).join(' / ')
  return props.showResults && correct && !sameKey(props.answers[n], correct) ? boxTextFor(correct) : ''
}
function boxState(n: number, correct?: string) {
  if (review.marks) return review.gapState(n)
  const v = props.answers[n]
  if (props.showResults && (v || correct)) return sameKey(v, correct) ? 'is-correct' : 'is-wrong'
  return ''
}
const gapBind = (n: number, correct?: string) => ({ n, text: props.answers[n] ? boxTextFor(props.answers[n]) : '', state: boxState(n, correct), over: dnd.over.value === n, disabled: props.disabled })
const gapOn = (n: number) => ({
  focus: () => focus(n),
  pick: () => dnd.clickGap(n),
  take: (e: DragEvent) => dnd.dragToken(props.answers[n]!, e, n),
  enter: () => { dnd.over.value = n },
  leave: () => { dnd.over.value = null },
  drop: (e: DragEvent) => dnd.dropOnGap(n, e)
})
// Each label's sentence split at its gap ("___" or "{n}"); one without a gap has its box after it.
const labels = computed(() => (props.question.questions ?? []).map((sub, idx) => ({ sub, text: gapSentences.value[idx] ?? sub.questionText ?? '', gaps: promptGaps(gapSentences.value[idx] ?? sub.questionText ?? '', sub.questionNumber ?? 0) })))

// Side-by-side split resize (desktop flex-row, matching Multilevel Labelling + IELTS SplitPane)
const splitEl = ref<HTMLElement>()
const imgPanel = ref<HTMLElement>()
const imgShare = ref(45)
let dragging = false

function clampShare(pct: number) {
  return Math.min(75, Math.max(22, pct))
}
function onPointerDown(e: PointerEvent) {
  dragging = true
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function onPointerMove(e: PointerEvent) {
  if (!dragging || !splitEl.value) return
  const box = splitEl.value.getBoundingClientRect()
  if (box.width <= 0) return
  imgShare.value = clampShare(((e.clientX - box.left) / box.width) * 100)
}
function onPointerUp() {
  dragging = false
}
function nudge(delta: number) {
  imgShare.value = clampShare(imgShare.value + delta)
}
</script>

<template>
  <div>
    <IxQuestionsHeading :question="question" />

    <div
      ref="splitEl"
      class="flex flex-col md:flex-row items-start gap-4 md:gap-0"
      data-testid="ix-labelling-split"
    >
      <div
        v-if="imageSrc"
        ref="imgPanel"
        class="w-full md:shrink-0 md:pr-3"
        :style="{ flexBasis: `${imgShare}%` }"
        data-testid="ix-labelling-image-pane"
      >
        <img
          :src="imageSrc"
          :alt="mode === 'map' ? 'Plan / map' : 'Diagram'"
          class="ix-image w-full object-contain select-none"
          draggable="false"
        >
      </div>

      <div
        v-if="imageSrc"
        class="hidden md:flex self-stretch items-center justify-center w-4 shrink-0 cursor-col-resize touch-none select-none group"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize image panel"
        data-testid="ix-labelling-resizer"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
      >
        <div class="relative h-full min-h-32 w-0.5 bg-current opacity-25 group-hover:opacity-60 transition-opacity flex items-center justify-center">
          <button
            type="button"
            class="flex items-center justify-center size-7 rounded border border-current bg-[var(--ix-bg,#fff)] text-current opacity-100 cursor-col-resize shadow-xs"
            aria-label="Resize map panel (arrow keys)"
            @keydown.left.prevent="nudge(-5)"
            @keydown.right.prevent="nudge(5)"
          >
            <UIcon
              name="i-lucide-grip-vertical"
              class="size-3.5"
            />
          </button>
        </div>
      </div>

      <div
        class="flex-1 min-w-0 w-full overflow-x-auto"
        :class="imageSrc ? 'md:pl-3' : ''"
        data-testid="ix-labelling-questions-pane"
      >
        <!-- A box of described choices: drag (or click) one into each label's gap. -->
        <div
          v-if="described"
          data-testid="ix-labelling-box"
        >
          <div
            class="ix-tokens"
            :class="{ 'is-over': dnd.over.value === 'list', 'is-listening': question.skill === 'LISTENING' }"
            @dragover.prevent="dnd.over.value = 'list'"
            @dragleave="dnd.over.value = null"
            @drop.prevent="dnd.dropOnList($event)"
          >
            <button
              v-for="o in options"
              :key="o.optionKey"
              type="button"
              class="ix-token"
              :class="{ 'is-used': dnd.used(o.optionKey), 'is-picked': dnd.picked.value === o.optionKey }"
              :draggable="!disabled"
              :disabled="disabled"
              @click="dnd.clickToken(o.optionKey)"
              @dragstart="dnd.dragToken(o.optionKey, $event)"
            >
              {{ boxTextFor(o.optionKey) }}
            </button>
          </div>
          <div style="margin-top: 20px">
            <div
              v-for="r in rows"
              :key="r.n"
              class="ix-item"
            >
              <div
                class="ix-prompt"
                style="margin-bottom: 6px"
              >
                <IxQuestionsNum :n="r.n" />
                <span>{{ r.text }}</span>
              </div>
              <IxQuestionsDropGap
                v-bind="gapBind(r.n, r.correct)"
                block
                v-on="gapOn(r.n)"
              />
              <span
                v-if="boxKeyText(r.n, r.correct)"
                class="ix-key"
              >{{ boxKeyText(r.n, r.correct) }}</span>
            </div>
          </div>
        </div>

        <template v-else-if="mode === 'map'">
          <div
            v-if="remainingText"
            class="ix-instruction"
            v-html="remainingText"
          />
          <IxQuestionsRadioGrid
            :rows="rows"
            :keys="options.map(o => o.optionKey)"
            :answers="answers"
            :disabled="disabled"
            :show-results="showResults"
            case-insensitive
            :unique="unique"
            @answer="(n, v) => emit('answer', n, v)"
          />
        </template>

        <div v-else>
          <div
            v-for="{ sub, text, gaps } in labels"
            :key="sub.questionNumber"
            class="ix-item ix-gapline"
          >
            <template v-if="gaps.nums.length">
              <template
                v-for="(part, i) in gaps.parts"
                :key="i"
              >
                <IxQuestionsBlank
                  v-if="i > 0"
                  :n="gaps.nums[i - 1]!"
                  :model-value="answers[gaps.nums[i - 1]!]"
                  :correct="sub.correctAnswer"
                  :disabled="disabled"
                  :show-results="showResults"
                  @answer="(n, v) => emit('answer', n, v)"
                /><span v-html="part" />
              </template>
            </template>
            <div
              v-else
              class="ix-prompt"
            >
              <IxQuestionsNum :n="sub.questionNumber ?? 0" />
              <span>
                <span
                  v-if="text"
                  v-html="text"
                />
                <IxQuestionsBlank
                  :n="sub.questionNumber ?? 0"
                  :model-value="answers[sub.questionNumber ?? 0]"
                  :correct="sub.correctAnswer"
                  :disabled="disabled"
                  :show-results="showResults"
                  @answer="(n, v) => emit('answer', n, v)"
                />
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
