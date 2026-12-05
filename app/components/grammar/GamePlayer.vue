<script setup lang="ts">
import type { LmsQuestionDto, LmsQuestionGrade } from '#shared/utils/lms'

const props = defineProps<{
  slug: string
  gameId: string | null
  title: string
  questions: LmsQuestionDto[]
  signedIn: boolean
  /** Played over the whole screen (the page shows the button that turns it on and off). */
  immersive?: boolean
}>()

const emit = defineEmits<{
  finished: [result: { percent: number, stars: number | null, best: Record<string, number> | null, xp: number }]
  exit: []
  immersive: [on: boolean]
}>()

const { t } = useI18n()
const toast = useToast()
const route = useRoute()

/** A question as played this round: choices shuffled and lettered again, with the way back to the stored letters. */
interface RoundItem {
  q: LmsQuestionDto
  toOriginal?: Record<string, string>
  toShown?: Record<string, string>
}

/** A new order every play, so a replay is practice and not memory. */
function buildRound(): RoundItem[] {
  return grammarShuffle(props.questions).map((q) => {
    const options = q.config?.options
    if ((q.type === 'SINGLE_CHOICE' || q.type === 'MCQ') && options?.length) {
      const r = relabelChoices(options)
      return { q: { ...q, config: { ...q.config, options: r.options } }, toOriginal: r.toOriginal, toShown: r.toShown }
    }
    return { q }
  })
}

const round = ref<RoundItem[]>(buildRound())
const step = ref(0)
const answers = reactive<Record<string, unknown>>({})
const grades = reactive<Record<string, LmsQuestionGrade>>({})
const checking = ref(false)
const finishing = ref(false)
const muted = ref(false)

onMounted(() => {
  muted.value = localStorage.getItem('grammar-muted') === '1'
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
watch(muted, v => localStorage.setItem('grammar-muted', v ? '1' : '0'))

interface FinishResult {
  percent: number
  correct: number
  total: number
  grades: Record<string, LmsQuestionGrade>
  stars: number | null
  best: Record<string, number> | null
  xp: number
}
const result = ref<FinishResult | null>(null)

const currentItem = computed(() => round.value[step.value] ?? null)
const current = computed(() => currentItem.value?.q ?? null)
const currentGrade = computed(() => (current.value ? grades[current.value.id] ?? null : null))
const progressPct = computed(() => {
  if (!round.value.length) return 0
  if (result.value) return 100
  return Math.round(((step.value + (currentGrade.value ? 1 : 0)) / round.value.length) * 100)
})

const hasAnswer = computed(() => {
  if (!current.value) return false
  const val = answers[current.value.id]
  if (val == null || val === '') return false
  if (Array.isArray(val)) return val.length > 0
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>
    if ('index' in obj) return typeof obj.index === 'number'
    return Object.values(obj).some(v => v != null && String(v).trim() !== '')
  }
  return true
})

/** The answer as the server knows it (shown letters turned back into the stored ones). */
function storedAnswer(item: RoundItem, val: unknown): unknown {
  const map = item.toOriginal
  if (!map) return val
  if (typeof val === 'string') return map[val.toUpperCase()] ?? val
  if (Array.isArray(val)) return val.map(v => map[String(v).toUpperCase()] ?? v)
  return val
}

/** The mark as the learner sees it (the right letters as shown on screen). */
function shownGrade(item: RoundItem, grade: LmsQuestionGrade): LmsQuestionGrade {
  const map = item.toShown
  if (!map || !Array.isArray(grade.expected)) return grade
  return { ...grade, expected: (grade.expected as string[]).map(k => map[String(k).toUpperCase()] ?? k) }
}

async function checkCurrent() {
  const item = currentItem.value
  if (!item || checking.value || currentGrade.value) return
  checking.value = true
  try {
    const res = await $fetch<{ grade: LmsQuestionGrade }>('/api/grammar/check', {
      method: 'POST',
      body: { questionId: item.q.id, answer: storedAnswer(item, answers[item.q.id]) }
    })
    grades[item.q.id] = shownGrade(item, res.grade)
    playLiveSound(res.grade.isCorrect ? 'correct' : 'wrong', muted.value)
  } catch (e) {
    toast.add({ title: t('grammar.checkError'), description: errorMessage(e), color: 'error' })
  } finally {
    checking.value = false
  }
}

async function nextOrFinish() {
  if (finishing.value) return
  if (step.value + 1 < round.value.length) {
    step.value++
    return
  }
  finishing.value = true
  try {
    const payloadAnswers: Record<string, unknown> = {}
    for (const item of round.value) payloadAnswers[item.q.id] = storedAnswer(item, answers[item.q.id] ?? null)
    const res = await $fetch<FinishResult>(`/api/grammar/${encodeURIComponent(props.slug)}/finish`, {
      method: 'POST',
      body: { gameId: props.gameId, answers: payloadAnswers }
    })
    result.value = res
    playLiveSound('podium', muted.value)
    emit('finished', { percent: res.percent, stars: res.stars, best: res.best, xp: res.xp })
  } catch (e) {
    toast.add({ title: t('grammar.checkError'), description: errorMessage(e), color: 'error' })
  } finally {
    finishing.value = false
  }
}

function replay() {
  round.value = buildRound()
  step.value = 0
  result.value = null
  for (const k of Object.keys(answers)) Reflect.deleteProperty(answers, k)
  for (const k of Object.keys(grades)) Reflect.deleteProperty(grades, k)
}

/** Leaving half way loses the answers: ask first. */
function requestExit() {
  const started = step.value > 0 || Object.keys(answers).length > 0
  if (!result.value && started && !window.confirm(t('grammar.exitConfirm'))) return
  emit('exit')
}

/** Enter checks, then goes on; 1–9 picks a choice. */
function onKey(e: KeyboardEvent) {
  if (result.value || !current.value || e.ctrlKey || e.metaKey || e.altKey) return
  const el = e.target as HTMLElement | null
  const tag = el?.tagName ?? ''
  const typing = tag === 'TEXTAREA' || tag === 'SELECT' || !!el?.isContentEditable
  if (e.key === 'Enter') {
    // A focused button gets its own click; a textarea needs Enter for itself.
    if (typing || tag === 'BUTTON' || tag === 'A' || e.shiftKey) return
    e.preventDefault()
    if (currentGrade.value) void nextOrFinish()
    else if (hasAnswer.value) void checkCurrent()
    return
  }
  if (typing || tag === 'INPUT' || currentGrade.value || !/^[1-9]$/.test(e.key)) return
  const q = current.value
  const opt = q.config?.options?.[Number(e.key) - 1]
  if (!opt) return
  if (q.type === 'SINGLE_CHOICE') {
    answers[q.id] = opt.key
  } else if (q.type === 'MCQ') {
    const picked = new Set(Array.isArray(answers[q.id]) ? answers[q.id] as string[] : [])
    if (picked.has(opt.key)) picked.delete(opt.key)
    else picked.add(opt.key)
    answers[q.id] = [...picked]
  }
}
</script>

<template>
  <div class="max-w-3xl w-full mx-auto flex flex-col gap-5">
    <!-- Top progress bar -->
    <div class="flex items-center gap-3">
      <UButton
        icon="i-lucide-x"
        color="neutral"
        variant="ghost"
        size="sm"
        :aria-label="t('common.back')"
        @click="requestExit()"
      />
      <div class="flex-1 h-3 rounded-full bg-elevated overflow-hidden">
        <div
          class="h-full rounded-full bg-primary transition-all duration-300"
          :style="{ width: `${progressPct}%` }"
        />
      </div>
      <span class="text-xs font-mono font-bold text-muted shrink-0">
        {{ Math.min(step + 1, round.length) }} / {{ round.length }}
      </span>
      <UButton
        :icon="muted ? 'i-lucide-volume-x' : 'i-lucide-volume-2'"
        color="neutral"
        variant="ghost"
        size="xs"
        :aria-label="muted ? t('grammar.unmute') : t('grammar.mute')"
        @click="muted = !muted"
      />
      <UButton
        :icon="immersive ? 'i-lucide-minimize-2' : 'i-lucide-maximize-2'"
        color="neutral"
        variant="ghost"
        size="xs"
        :aria-label="immersive ? t('grammar.exitFullScreen') : t('grammar.fullScreen')"
        :title="immersive ? t('grammar.exitFullScreen') : t('grammar.fullScreen')"
        :aria-pressed="!!immersive"
        data-testid="grammar-fullscreen"
        @click="emit('immersive', !immersive)"
      />
    </div>

    <!-- Result Celebration Screen -->
    <UCard
      v-if="result"
      class="text-center shadow-sm"
    >
      <div class="py-6 flex flex-col items-center gap-4">
        <span class="text-5xl">
          {{ result.percent >= 90 ? '🏆' : result.percent >= 70 ? '🌟' : '💪' }}
        </span>

        <div>
          <h2 class="text-2xl sm:text-3xl font-black text-highlighted">
            {{ title }}
          </h2>
          <p class="text-sm text-muted mt-1">
            {{ t('grammar.roundSummary', { correct: result.correct, total: result.total }) }}
          </p>
        </div>

        <div class="flex flex-wrap items-center justify-center gap-3">
          <div class="rounded-2xl border border-default bg-elevated/50 px-5 py-3">
            <p class="text-xs text-muted">
              {{ t('grammar.score') }}
            </p>
            <p class="font-mono text-3xl font-black text-primary">
              {{ result.percent }}%
            </p>
          </div>
          <div
            v-if="result.stars !== null"
            class="rounded-2xl border border-default bg-elevated/50 px-5 py-3"
          >
            <p class="text-xs text-muted">
              {{ t('grammar.topicStars') }}
            </p>
            <div class="flex items-center justify-center gap-1 mt-1">
              <UIcon
                v-for="s in 3"
                :key="s"
                name="i-lucide-star"
                class="size-6"
                :class="s <= (result.stars ?? 0) ? 'text-amber-400 fill-amber-400' : 'text-muted/30'"
              />
            </div>
          </div>
        </div>

        <UBadge
          v-if="result.xp > 0"
          :label="`+${result.xp} XP`"
          icon="i-lucide-sparkles"
          color="success"
          variant="soft"
          size="lg"
        />

        <UAlert
          v-if="!signedIn"
          color="primary"
          variant="soft"
          icon="i-lucide-log-in"
          :title="t('grammar.guestSaveTitle')"
          :description="t('grammar.guestSaveDesc')"
          :actions="[{ label: t('nav.signIn'), to: `/login?next=${encodeURIComponent(route.fullPath)}`, color: 'primary' }]"
          class="text-start max-w-md"
        />

        <div class="flex flex-wrap items-center justify-center gap-2 pt-2">
          <UButton
            :label="t('grammar.playAgain')"
            icon="i-lucide-rotate-ccw"
            color="neutral"
            variant="outline"
            size="lg"
            @click="replay"
          />
          <UButton
            :label="t('grammar.backToTopic')"
            icon="i-lucide-arrow-right"
            trailing
            color="primary"
            size="lg"
            @click="emit('exit')"
          />
        </div>
      </div>
    </UCard>

    <!-- Active Question Stage -->
    <template v-else-if="current">
      <div class="flex items-center justify-between gap-2">
        <p class="text-sm font-extrabold text-primary">
          {{ title }}
        </p>
      </div>

      <LmsQuestionPlayer
        :key="current.id"
        :question="current"
        :index="step"
        :model-value="answers[current.id]"
        :grade="currentGrade"
        :disabled="!!currentGrade"
        @update:model-value="answers[current.id] = $event"
      />

      <!-- Bottom Check / Continue Bar -->
      <div
        class="sticky bottom-3 z-10 rounded-2xl border p-3.5 sm:p-4 shadow-md flex flex-wrap items-center justify-between gap-3 transition-colors"
        :class="currentGrade
          ? (currentGrade.isCorrect
            ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/60'
            : 'border-rose-500/40 bg-rose-50 dark:bg-rose-950/60')
          : 'border-default bg-default/95 backdrop-blur'"
      >
        <div
          v-if="currentGrade"
          class="flex items-center gap-2.5 min-w-0 flex-1"
        >
          <UIcon
            :name="currentGrade.isCorrect ? 'i-lucide-check-circle-2' : 'i-lucide-x-circle'"
            class="size-6 shrink-0"
            :class="currentGrade.isCorrect ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'"
          />
          <div class="min-w-0">
            <p
              class="font-black text-sm sm:text-base"
              :class="currentGrade.isCorrect ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'"
            >
              {{ currentGrade.isCorrect ? t('grammar.correct') : t('grammar.incorrect') }}
            </p>
            <p
              v-if="currentGrade.explanation"
              class="text-xs text-toned line-clamp-2"
            >
              {{ currentGrade.explanation }}
            </p>
          </div>
        </div>
        <div
          v-else
          class="text-xs text-muted"
        >
          {{ t('grammar.checkHint') }}
        </div>

        <UButton
          v-if="!currentGrade"
          :label="t('grammar.check')"
          icon="i-lucide-check"
          color="primary"
          size="lg"
          :loading="checking"
          :disabled="!hasAnswer"
          data-testid="grammar-check-btn"
          @click="checkCurrent"
        />
        <UButton
          v-else
          :label="step + 1 < round.length ? t('grammar.next') : t('grammar.finish')"
          icon="i-lucide-arrow-right"
          trailing
          :color="currentGrade.isCorrect ? 'success' : 'error'"
          size="lg"
          :loading="finishing"
          data-testid="grammar-next-btn"
          @click="nextOrFinish"
        />
      </div>
    </template>
  </div>
</template>
